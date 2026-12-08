import http from 'node:http';
import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/security.js';

/**
 * Gateway do Cofre (módulo do TechOps — login único).
 *
 * Regras de acesso (Zero Trust, validadas no servidor):
 * - Apenas usuários ativos com perfil `super-admin` podem acessar o Cofre.
 * - Alterações na área de schemas e bancos de dados (POST/PUT/PATCH/DELETE em /v1/db/*)
 *   e visualização da Auditoria (/v1/db/audit-logs) são permitidas SOMENTE para o e-mail
 *   autorizado em COFRE_DB_ADMIN_EMAIL (padrão: giovani.maia@v4company.com).
 * - Nas demais áreas (Senhas de Apps e Chaves de API), todos os super-admins podem
 *   acessar, criar e editar.
 */

const FORWARDED_REQUEST_HEADERS = ['content-type', 'content-length', 'accept', 'x-request-id'];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function sendError(res, status, code, message) {
  res.status(status).set('Cache-Control', 'no-store').json({ error: { code, message } });
}

function isDbSchemaAdmin(user) {
  const email = String(user?.email || '').trim().toLowerCase();
  return Boolean(email && env.cofre.dbAdminEmail && email === env.cofre.dbAdminEmail);
}

function requireSuperAdmin(req, res, next) {
  if (req.user?.access_role_slug === 'super-admin') return next();
  return sendError(res, 403, 'COFRE_SUPER_ADMIN_ONLY', 'Acesso restrito a super administradores.');
}

function enforceCofrePolicies(req, res, next) {
  const method = String(req.method || 'GET').toUpperCase();
  const path = String(req.url || '/');
  const isOwnerAdmin = isDbSchemaAdmin(req.user);

  if (path.startsWith('/v1/db/audit-logs') && !isOwnerAdmin) {
    return sendError(
      res,
      403,
      'COFRE_AUDIT_FORBIDDEN',
      'Apenas o administrador autorizado pode visualizar a trilha de auditoria.'
    );
  }

  if (MUTATING_METHODS.has(method) && path.startsWith('/v1/db/') && !isOwnerAdmin) {
    return sendError(
      res,
      403,
      'COFRE_DB_FORBIDDEN',
      'Apenas o administrador autorizado pode fazer alterações em schemas e bancos de dados.'
    );
  }
  return next();
}

function cofreProxy(req, res) {
  if (!env.cofre.gatewaySecret) {
    return sendError(res, 503, 'COFRE_GATEWAY', 'Módulo Cofre não configurado (COFRE_GATEWAY_SECRET ausente).');
  }

  const headers = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  // Identidade confiável (vem do banco do TechOps, nunca do cliente)
  headers['x-gateway-secret'] = env.cofre.gatewaySecret;
  headers['x-gateway-user-email'] = String(req.user.email || '');
  headers['x-gateway-user-name'] = encodeURIComponent(String(req.user.name || ''));
  headers.host = `${env.cofre.host}:${env.cofre.port}`;

  const upstreamReq = http.request(
    {
      host: env.cofre.host,
      port: env.cofre.port,
      method: req.method,
      path: `/api${req.url || '/'}`,
      headers,
      timeout: 60_000,
    },
    (upstreamRes) => {
      const outHeaders = {
        'content-type': upstreamRes.headers['content-type'] || 'application/json',
        'cache-control': 'no-store',
      };
      res.writeHead(upstreamRes.statusCode || 502, outHeaders);
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on('timeout', () => upstreamReq.destroy(new Error('timeout')));
  upstreamReq.on('error', () => {
    if (res.headersSent) return res.destroy();
    return sendError(res, 502, 'COFRE_GATEWAY', 'O serviço do Cofre está indisponível no momento.');
  });

  return req.pipe(upstreamReq);
}

/**
 * Montar em /api/cofre ANTES de express.json (o corpo é repassado em stream).
 * Ordem: rate limit -> autenticação TechOps -> exige super-admin -> política de schemas -> proxy.
 */
const router = Router();
router.use(rateLimit({ limit: 600 }), authenticate, requireSuperAdmin);

router.get('/permissions', (req, res) => {
  const isOwnerAdmin = isDbSchemaAdmin(req.user);
  res.set('Cache-Control', 'no-store').json({
    data: {
      canManageSchemas: isOwnerAdmin,
      canViewAudit: isOwnerAdmin,
    },
  });
});

router.use(enforceCofrePolicies, cofreProxy);

export const cofreGatewayRoutes = router;
