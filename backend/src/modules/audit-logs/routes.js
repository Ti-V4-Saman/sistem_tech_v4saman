import { Router } from 'express';
import { query } from '../../db/pool.js';
import { authenticate } from '../../middleware/auth.js';
import { recordAudit } from '../../middleware/audit.js';
import { rateLimit } from '../../middleware/security.js';
import { asyncHandler, HttpError, ok } from '../../utils/http.js';

/**
 * Auditoria Geral do TechOps.
 *
 * Regras de segurança (Zero Trust):
 * - Leitura (GET /api/audit-logs): exclusiva para `super-admin`.
 * - Dados do Cofre são estritamente excluídos desta trilha (permanecem visíveis
 *   somente na auditoria própria do Cofre, restrita ao administrador responsável).
 * - DTO allowlist: nunca expõe payloads brutos (`before_data`, `after_data`, tokens).
 * - Registro de navegação (POST /api/audit-logs/page-view): qualquer usuário autenticado,
 *   com allowlist de rotas do TechOps (nunca grava `/cofre`).
 */

const PAGE_LABELS = {
  '/': 'Início',
  '/dashboard': 'Operação',
  '/dashboard-briu': 'Dashboard BRIU',
  '/clientes': 'Clientes',
  '/documentos': 'Documentos',
  '/telefonia': 'Telefonia',
  '/fluxos': 'Modelos de Fluxos',
  '/alertas': 'Alertas',
  '/controle': 'Área de Controle',
  '/configuracoes': 'Configurações',
  '/auditoria': 'Auditoria',
  '/servidores': 'Monitoramento de Servidores',
  '/perfil': 'Minha Conta',
  '/sobre-nos': 'Sobre Nós',
  '/ajuda': 'Ajuda & Suporte',
};

const VALID_CATEGORIES = new Set(['all', 'navigation', 'auth', 'changes']);

function requireSuperAdmin(req, _res, next) {
  if (req.user?.access_role_slug === 'super-admin') return next();
  return next(new HttpError(403, 'Acesso restrito a super administradores.'));
}

function normalizePath(rawPath) {
  const clean = String(rawPath || '').trim().split('?')[0].split('#')[0];
  if (!clean) return '';
  if (clean.length > 1 && clean.endsWith('/')) return clean.slice(0, -1);
  return clean;
}

function deriveStatus(severity, action) {
  const sev = String(severity || '').toLowerCase();
  const act = String(action || '').toLowerCase();
  if (sev === 'error' || sev === 'failed' || act.includes('fail') || act.includes('denied')) {
    return 'failure';
  }
  return 'success';
}

function toAuditLogDto(row) {
  const entityType = String(row.entity_type || '');
  const action = String(row.action || '');
  const summary = String(row.summary || '').trim();
  const targetLabel = summary || (row.entity_id ? `${entityType} #${row.entity_id}` : entityType || 'Sistema');

  return {
    id: row.id,
    createdAt: row.created_at,
    action,
    entityType,
    targetLabel,
    actorName: row.actor_name || 'Sistema',
    actorEmail: row.actor_email || '—',
    status: deriveStatus(row.severity, action),
    severity: row.severity || 'info',
  };
}

export const auditLogRoutes = Router();

auditLogRoutes.use(authenticate);

// Registra navegação nas telas do TechOps (exceto Cofre)
auditLogRoutes.post(
  '/page-view',
  rateLimit({ windowMs: 60_000, limit: 180 }),
  asyncHandler(async (req, res) => {
    const path = normalizePath(req.body?.path);

    // Cofre nunca entra na auditoria geral do TechOps
    if (!path || path === '/cofre' || path.startsWith('/cofre/')) {
      return ok(res, { recorded: false });
    }

    const pageLabel = PAGE_LABELS[path];
    if (!pageLabel) {
      return ok(res, { recorded: false });
    }

    await recordAudit({
      organizationId: req.user.organization_id || null,
      userId: req.user.id,
      entityType: 'navigation',
      entityId: null,
      action: 'page_view',
      summary: `${pageLabel} (${path})`,
      severity: 'info',
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || null,
    });

    return ok(res, { recorded: true });
  })
);

// Lista trilha de auditoria geral do TechOps (somente super-admin, sem dados do Cofre)
auditLogRoutes.get(
  '/',
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const rawLimit = Number(req.query.limit || 150);
    const limit = Number.isFinite(rawLimit) ? Math.min(300, Math.max(1, Math.floor(rawLimit))) : 150;
    const rawCategory = String(req.query.category || 'all').trim().toLowerCase();
    const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'all';
    const search = String(req.query.search || '').trim().slice(0, 120);

    const conditions = [
      "a.entity_type NOT LIKE 'cofre%'",
      "a.action NOT LIKE 'cofre%'",
      "a.entity_type NOT IN ('vault_app', 'vault_credential', 'api_key', 'db_schema', 'db_user')",
      "COALESCE(a.summary, '') NOT LIKE '%/cofre%'",
    ];
    const params = [];

    if (req.user.organization_id) {
      conditions.push('(a.organization_id = ? OR a.organization_id IS NULL)');
      params.push(req.user.organization_id);
    }

    if (category === 'navigation') {
      conditions.push("a.entity_type = 'navigation'");
    } else if (category === 'auth') {
      conditions.push("a.entity_type = 'auth'");
    } else if (category === 'changes') {
      conditions.push("a.entity_type NOT IN ('navigation', 'auth')");
    }

    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(COALESCE(u.name, \'\') LIKE ? OR COALESCE(u.email, \'\') LIKE ? OR a.action LIKE ? OR a.entity_type LIKE ? OR COALESCE(a.summary, \'\') LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }

    const sql = `
      SELECT a.id,
             a.created_at,
             a.entity_type,
             a.entity_id,
             a.action,
             a.summary,
             a.severity,
             u.name AS actor_name,
             u.email AS actor_email
        FROM audit_logs a
        LEFT JOIN users u ON u.id = a.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.created_at DESC
       LIMIT ${limit}
    `;

    const { rows } = await query(sql, params);
    return ok(res, rows.map(toAuditLogDto));
  })
);
