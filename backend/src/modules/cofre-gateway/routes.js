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
 * - Auditoria do Cofre (/v1/db/audit-logs) e gestão de schemas / edição / exclusão /
 *   permissões de administrador de banco são exclusivas de COFRE_DB_ADMIN_EMAIL
 *   (padrão: giovani.maia@v4company.com).
 * - Demais super-admins podem criar usuários de banco e vincular usuários existentes
 *   a bancos, porém limitados estritamente aos presets `readonly` ou `readwrite`
 *   (nunca `admin` nem `custom`).
 * - Nas demais áreas (Senhas de Apps e Chaves de API), todos os super-admins podem
 *   acessar, criar e editar.
 */

const FORWARDED_REQUEST_HEADERS = ['content-type', 'content-length', 'accept', 'x-request-id'];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_NON_OWNER_PRESETS = new Set(['readonly', 'readwrite']);
const MAX_INSPECT_BODY_BYTES = 100 * 1024;

// Rotas de banco permitidas a outros super-admins (com restrição de preset <= readwrite)
const CREATE_DB_USER_PATH = /^\/v1\/db\/schemas\/[^/?#]+\/databases\/[^/?#]+\/users\/?$/;
const GRANT_DB_USER_PATH = /^\/v1\/db\/schemas\/[^/?#]+\/databases\/[^/?#]+\/users\/[^/?#]+\/privileges\/?$/;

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

function readRawBody(req, maxBytes = MAX_INSPECT_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function enforceCofrePolicies(req, res, next) {
  const method = String(req.method || 'GET').toUpperCase();
  const path = String(req.url || '/').split('?')[0];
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
    const isCreateUser = method === 'POST' && CREATE_DB_USER_PATH.test(path);
    const isGrantUser = method === 'PUT' && GRANT_DB_USER_PATH.test(path);

    if (!isCreateUser && !isGrantUser) {
      return sendError(
        res,
        403,
        'COFRE_DB_FORBIDDEN',
        'Apenas o administrador autorizado pode alterar schemas ou editar/excluir usuários de banco.'
      );
    }

    try {
      const rawBody = await readRawBody(req);
      let parsed = null;
      try {
        parsed = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return sendError(res, 400, 'INVALID_JSON', 'Corpo JSON inválido.');
      }

      const preset = typeof parsed?.preset === 'string' ? parsed.preset.trim() : '';
      if (!ALLOWED_NON_OWNER_PRESETS.has(preset)) {
        return sendError(
          res,
          403,
          'COFRE_DB_PRIVILEGE_FORBIDDEN',
          'Você só pode conceder permissão de Somente Leitura ou Leitura e Escrita. Permissões de administrador são restritas ao administrador responsável.'
        );
      }

      // Garante que privilégios customizados nunca sejam enviados para escalar acesso
      const sanitized = { ...parsed, preset, privileges: [] };
      req.cofreBufferedBody = Buffer.from(JSON.stringify(sanitized), 'utf8');
      return next();
    } catch (err) {
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Requisição excede o tamanho permitido.');
      }
      return sendError(res, 400, 'INVALID_REQUEST', 'Não foi possível validar a requisição.');
    }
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
  if (req.cofreBufferedBody) {
    headers['content-length'] = String(req.cofreBufferedBody.length);
    headers['content-type'] = 'application/json';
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

  if (req.cofreBufferedBody) {
    upstreamReq.end(req.cofreBufferedBody);
    return undefined;
  }

  return req.pipe(upstreamReq);
}

/**
 * Montar em /api/cofre ANTES de express.json (o corpo é repassado em stream ou validado no gateway).
 * Ordem: rate limit -> autenticação TechOps -> exige super-admin -> política do Cofre -> proxy.
 */
const router = Router();
router.use(rateLimit({ limit: 600 }), authenticate, requireSuperAdmin);

router.get('/permissions', (req, res) => {
  const isOwnerAdmin = isDbSchemaAdmin(req.user);
  res.set('Cache-Control', 'no-store').json({
    data: {
      canManageSchemas: isOwnerAdmin,
      canCreateOrLinkDbUsers: true,
      canGrantDbAdmin: isOwnerAdmin,
      canViewAudit: isOwnerAdmin,
    },
  });
});

router.use(enforceCofrePolicies, cofreProxy);

export const cofreGatewayRoutes = router;
