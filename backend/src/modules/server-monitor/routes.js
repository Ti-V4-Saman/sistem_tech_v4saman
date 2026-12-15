import { Router } from 'express';
import { query } from '../../db/pool.js';
import { authenticate } from '../../middleware/auth.js';
import { audit } from '../../middleware/audit.js';
import { decryptSecret } from '../../utils/crypto.js';
import { asyncHandler, created, HttpError, ok } from '../../utils/http.js';
import { createId } from '../../utils/id.js';
import {
  encryptCredential,
  ensureServerMonitorTables,
  getMonitorSettingsRaw,
  isValidGoogleChatWebhook,
  rescheduleServerMonitor,
  runMonitoringCycle,
  sendGoogleChatMessage,
  toServerDto,
  toSettingsDto,
} from './monitor.service.js';

const HOST_PATTERN = /^[a-zA-Z0-9.-]{1,180}$/;
const SSH_USER_PATTERN = /^[a-zA-Z0-9._-]{1,80}$/;
const AUTH_TYPES = new Set(['password', 'private_key']);
const RANGE_HOURS_MAP = Object.freeze({
  recent: null,
  '1h': 1,
  '6h': 6,
  '24h': 24,
  '72h': 72,
  '7d': 7 * 24,
  '14d': 14 * 24,
});
const HISTORY_SLOTS = 36;
const STATUS_SEVERITY = {
  online: 0,
  warning: 1,
  critical: 2,
  offline: 3,
};

function avgOrNull(values) {
  const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (valid.length === 0) return null;
  return Number((valid.reduce((acc, v) => acc + v, 0) / valid.length).toFixed(1));
}

function buildBucketedHistory(rows, hours, nowMs) {
  const windowMs = hours * 3600 * 1000;
  const startMs = nowMs - windowMs;
  const slotMs = windowMs / HISTORY_SLOTS;
  const buckets = Array.from({ length: HISTORY_SLOTS }, () => []);

  for (const row of rows) {
    const ts = new Date(row.checked_at).getTime();
    if (!Number.isFinite(ts) || ts < startMs || ts > nowMs + 60_000) continue;
    const idx = Math.min(HISTORY_SLOTS - 1, Math.max(0, Math.floor((ts - startMs) / slotMs)));
    buckets[idx].push(row);
  }

  return buckets.map((items, idx) => {
    if (items.length === 0) return null;
    let worst = 'online';
    let firstError = null;
    let latestCheckedAt = items[0].checked_at;
    let dockerUnhealthyMax = 0;

    for (const item of items) {
      const st = item.status || 'offline';
      if ((STATUS_SEVERITY[st] ?? 3) > (STATUS_SEVERITY[worst] ?? 0)) {
        worst = st;
      }
      if (!firstError && item.error_message) firstError = item.error_message;
      if (new Date(item.checked_at).getTime() > new Date(latestCheckedAt).getTime()) {
        latestCheckedAt = item.checked_at;
      }
      dockerUnhealthyMax = Math.max(dockerUnhealthyMax, Number(item.docker_unhealthy || 0));
    }

    return {
      status: worst,
      cpu: avgOrNull(items.map((i) => (i.cpu_percent !== null ? Number(i.cpu_percent) : null))),
      memory: avgOrNull(items.map((i) => (i.memory_percent !== null ? Number(i.memory_percent) : null))),
      disk: avgOrNull(items.map((i) => (i.disk_percent !== null ? Number(i.disk_percent) : null))),
      load1m: avgOrNull(items.map((i) => (i.load_1m !== null ? Number(i.load_1m) : null))),
      latencyMs: (() => {
        const v = avgOrNull(items.map((i) => (i.latency_ms !== null ? Number(i.latency_ms) : null)));
        return v !== null ? Math.round(v) : null;
      })(),
      dockerRunning: items[items.length - 1].docker_running !== null ? Number(items[items.length - 1].docker_running) : null,
      dockerUnhealthy: dockerUnhealthyMax,
      error: firstError,
      checkedAt: latestCheckedAt,
      windowStart: new Date(startMs + idx * slotMs).toISOString(),
      windowEnd: new Date(startMs + (idx + 1) * slotMs).toISOString(),
      sampleCount: items.length,
    };
  });
}

function requireSuperAdmin(req, _res, next) {
  if (req.user?.access_role_slug === 'super-admin') return next();
  return next(new HttpError(403, 'Acesso restrito a super administradores.'));
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export const serverMonitorRoutes = Router();
serverMonitorRoutes.use(authenticate, requireSuperAdmin);

// Visão geral: KPIs + servidores com 36 quadradinhos de histórico (recente ou por período) + incidentes + config
serverMonitorRoutes.get(
  '/overview',
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();
    const rawRange = String(req.query?.range || 'recent').trim().toLowerCase();
    const range = Object.prototype.hasOwnProperty.call(RANGE_HOURS_MAP, rawRange) ? rawRange : 'recent';
    const rangeHours = RANGE_HOURS_MAP[range];

    const settingsRow = await getMonitorSettingsRaw();
    const { rows: servers } = await query(
      `SELECT * FROM monitored_servers ORDER BY is_enabled DESC, name ASC`
    );

    const serverIds = servers.map((s) => s.id);
    const checksByServer = new Map();
    const uptimeStatsByServer = new Map();

    if (serverIds.length > 0) {
      if (rangeHours === null) {
        const { rows: checkRows } = await query(
          `SELECT server_id, status, cpu_percent, memory_percent, disk_percent, load_1m, latency_ms, docker_running, docker_unhealthy, error_message, checked_at
             FROM server_health_checks
            WHERE checked_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 48 HOUR)
            ORDER BY checked_at DESC
            LIMIT 1200`
        );

        for (const row of checkRows) {
          const list = checksByServer.get(row.server_id) || [];
          if (list.length < HISTORY_SLOTS) {
            list.push({
              status: row.status,
              cpu: row.cpu_percent !== null ? Number(row.cpu_percent) : null,
              memory: row.memory_percent !== null ? Number(row.memory_percent) : null,
              disk: row.disk_percent !== null ? Number(row.disk_percent) : null,
              load1m: row.load_1m !== null ? Number(row.load_1m) : null,
              latencyMs: row.latency_ms !== null ? Number(row.latency_ms) : null,
              dockerRunning: row.docker_running !== null ? Number(row.docker_running) : null,
              dockerUnhealthy: Number(row.docker_unhealthy || 0),
              error: row.error_message || null,
              checkedAt: row.checked_at,
            });
            checksByServer.set(row.server_id, list);
          }
        }

        // Ordena cronologicamente (mais antigo à esquerda -> mais recente à direita)
        for (const [key, list] of checksByServer.entries()) {
          const ordered = list.reverse();
          checksByServer.set(key, ordered);
          const total = ordered.length;
          const healthy = ordered.filter((c) => c.status === 'online' || c.status === 'warning').length;
          uptimeStatsByServer.set(key, { total, healthy });
        }
      } else {
        const { rows: checkRows } = await query(
          `SELECT server_id, status, cpu_percent, memory_percent, disk_percent, load_1m, latency_ms, docker_running, docker_unhealthy, error_message, checked_at
             FROM server_health_checks
            WHERE checked_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR)
            ORDER BY checked_at ASC`,
          [rangeHours]
        );

        const rawByServer = new Map();
        for (const row of checkRows) {
          const arr = rawByServer.get(row.server_id) || [];
          arr.push(row);
          rawByServer.set(row.server_id, arr);
        }

        const nowMs = Date.now();
        for (const s of servers) {
          const rawRows = rawByServer.get(s.id) || [];
          checksByServer.set(s.id, buildBucketedHistory(rawRows, rangeHours, nowMs));
          const total = rawRows.length;
          const healthy = rawRows.filter((r) => r.status === 'online' || r.status === 'warning').length;
          uptimeStatsByServer.set(s.id, { total, healthy });
        }
      }
    }

    const serverDtos = servers.map((s) => {
      const dto = toServerDto(s, checksByServer.get(s.id) || []);
      const stat = uptimeStatsByServer.get(s.id);
      dto.rangeUptimePercent =
        stat && stat.total > 0 ? Number(((stat.healthy / stat.total) * 100).toFixed(1)) : null;
      return dto;
    });

    const { rows: incidents } = await query(
      `SELECT id, server_id, server_name, incident_type, severity, status, summary, metric_value, notified, notified_at, opened_at, resolved_at
         FROM server_monitor_incidents
        ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, opened_at DESC
        LIMIT 80`
    );

    // Calcula KPIs gerais
    const activeServers = serverDtos.filter((s) => s.isEnabled);
    const summary = {
      total: serverDtos.length,
      active: activeServers.length,
      paused: serverDtos.length - activeServers.length,
      online: activeServers.filter((s) => s.status === 'online').length,
      warning: activeServers.filter((s) => s.status === 'warning').length,
      critical: activeServers.filter((s) => s.status === 'critical' || s.status === 'offline').length,
      openIncidents: incidents.filter((i) => i.status === 'open').length,
      uptime24h: (() => {
        let totalChecks = 0;
        let healthyChecks = 0;
        for (const s of activeServers) {
          const stat = uptimeStatsByServer.get(s.id);
          if (stat) {
            totalChecks += stat.total;
            healthyChecks += stat.healthy;
          }
        }
        if (totalChecks === 0) return null;
        return Number(((healthyChecks / totalChecks) * 100).toFixed(2));
      })(),
    };

    return ok(res, {
      range,
      settings: toSettingsDto(settingsRow),
      summary,
      servers: serverDtos,
      incidents: incidents.map((i) => ({
        id: i.id,
        serverId: i.server_id,
        serverName: i.server_name,
        type: i.incident_type,
        severity: i.severity,
        status: i.status,
        summary: i.summary,
        metricValue: i.metric_value,
        notified: Boolean(i.notified),
        notifiedAt: i.notified_at,
        openedAt: i.opened_at,
        resolvedAt: i.resolved_at,
      })),
    });
  })
);

// Força verificação imediata (1 servidor síncrono; todos em background para não travar a API)
serverMonitorRoutes.post(
  '/check-now',
  audit('server_monitor', 'check_now'),
  asyncHandler(async (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' && req.body.serverId.trim()
      ? req.body.serverId.trim()
      : null;

    if (serverId) {
      const outcome = await runMonitoringCycle({ serverId, force: true });
      return ok(res, outcome);
    }

    // Dispara em segundo plano para todos os servidores (evita travar conexão HTTP/Nginx)
    runMonitoringCycle({ force: true }).catch((err) => {
      console.error('[server-monitor] erro no check-now em segundo plano:', err.message);
    });
    return ok(res, { started: true, background: true }, 202);
  })
);

// Cadastrar novo servidor / droplet
serverMonitorRoutes.post(
  '/servers',
  audit('monitored_server', 'create'),
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();

    const name = String(req.body?.name || '').trim().slice(0, 120);
    const dropletId = String(req.body?.dropletId || '').trim().slice(0, 40) || null;
    const host = String(req.body?.host || '').trim();
    const sshPort = clampInt(req.body?.sshPort, 1, 65535, 22);
    const sshUser = String(req.body?.sshUser || 'root').trim();
    const authType = String(req.body?.authType || 'password').trim();
    const secret = String(req.body?.secret || '');
    const isEnabled = req.body?.isEnabled === false ? 0 : 1;
    const checkDocker = req.body?.checkDocker === false ? 0 : 1;
    const notes = String(req.body?.notes || '').trim().slice(0, 255) || null;

    if (name.length < 2) throw new HttpError(400, 'Informe o nome do servidor (mínimo 2 caracteres).');
    if (!HOST_PATTERN.test(host)) throw new HttpError(400, 'IP ou hostname inválido.');
    if (!SSH_USER_PATTERN.test(sshUser)) throw new HttpError(400, 'Usuário SSH inválido.');
    if (!AUTH_TYPES.has(authType)) throw new HttpError(400, 'Tipo de autenticação inválido.');
    if (!secret.trim()) throw new HttpError(400, 'Informe a senha ou chave privada SSH.');

    const id = createId();
    await query(
      `INSERT INTO monitored_servers
        (id, organization_id, name, droplet_id, host, ssh_port, ssh_user, auth_type, encrypted_secret, is_enabled, check_docker, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user.organization_id || null,
        name,
        dropletId,
        host,
        sshPort,
        sshUser,
        authType,
        encryptCredential(secret),
        isEnabled,
        checkDocker,
        notes,
      ]
    );

    const { rows } = await query(`SELECT * FROM monitored_servers WHERE id = ? LIMIT 1`, [id]);
    return created(res, toServerDto(rows[0], []));
  })
);

// Editar servidor / ativar ou desativar monitoramento individual
serverMonitorRoutes.patch(
  '/servers/:id',
  audit('monitored_server', 'update'),
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();
    const { rows: existingRows } = await query(
      `SELECT * FROM monitored_servers WHERE id = ? LIMIT 1`,
      [req.params.id]
    );
    const existing = existingRows[0];
    if (!existing) throw new HttpError(404, 'Servidor não encontrado.');

    const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 120) : existing.name;
    const dropletId = req.body?.dropletId !== undefined ? (String(req.body.dropletId).trim().slice(0, 40) || null) : existing.droplet_id;
    const host = req.body?.host !== undefined ? String(req.body.host).trim() : existing.host;
    const sshPort = req.body?.sshPort !== undefined ? clampInt(req.body.sshPort, 1, 65535, existing.ssh_port) : existing.ssh_port;
    const sshUser = req.body?.sshUser !== undefined ? String(req.body.sshUser).trim() : existing.ssh_user;
    const authType = req.body?.authType !== undefined ? String(req.body.authType).trim() : existing.auth_type;
    const isEnabled = req.body?.isEnabled !== undefined ? (req.body.isEnabled ? 1 : 0) : existing.is_enabled;
    const checkDocker = req.body?.checkDocker !== undefined ? (req.body.checkDocker ? 1 : 0) : existing.check_docker;
    const notes = req.body?.notes !== undefined ? (String(req.body.notes).trim().slice(0, 255) || null) : existing.notes;
    const newSecret = typeof req.body?.secret === 'string' && req.body.secret.trim() ? req.body.secret : null;

    if (name.length < 2) throw new HttpError(400, 'Nome do servidor inválido.');
    if (!HOST_PATTERN.test(host)) throw new HttpError(400, 'IP ou hostname inválido.');
    if (!SSH_USER_PATTERN.test(sshUser)) throw new HttpError(400, 'Usuário SSH inválido.');
    if (!AUTH_TYPES.has(authType)) throw new HttpError(400, 'Tipo de autenticação inválido.');

    const encryptedSecret = newSecret ? encryptCredential(newSecret) : existing.encrypted_secret;

    await query(
      `UPDATE monitored_servers
          SET name = ?,
              droplet_id = ?,
              host = ?,
              ssh_port = ?,
              ssh_user = ?,
              auth_type = ?,
              encrypted_secret = ?,
              is_enabled = ?,
              check_docker = ?,
              notes = ?
        WHERE id = ?`,
      [name, dropletId, host, sshPort, sshUser, authType, encryptedSecret, isEnabled, checkDocker, notes, existing.id]
    );

    const { rows } = await query(`SELECT * FROM monitored_servers WHERE id = ? LIMIT 1`, [existing.id]);
    return ok(res, toServerDto(rows[0], []));
  })
);

// Remover servidor
serverMonitorRoutes.delete(
  '/servers/:id',
  audit('monitored_server', 'delete'),
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();
    const { rows } = await query(`SELECT id FROM monitored_servers WHERE id = ? LIMIT 1`, [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'Servidor não encontrado.');
    await query(`DELETE FROM monitored_servers WHERE id = ?`, [req.params.id]);
    return ok(res, { deleted: true });
  })
);

// Atualizar configurações globais (ativar/desativar monitoramento, limiares, Google Chat webhook)
serverMonitorRoutes.patch(
  '/settings',
  audit('server_monitor_settings', 'update'),
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();
    const current = await getMonitorSettingsRaw();

    const monitoringEnabled =
      req.body?.monitoringEnabled !== undefined ? (req.body.monitoringEnabled ? 1 : 0) : current.monitoring_enabled;
    const intervalMinutes =
      req.body?.intervalMinutes !== undefined
        ? clampInt(req.body.intervalMinutes, 1, 60, current.interval_minutes)
        : current.interval_minutes;
    const offlineThresholdCycles =
      req.body?.offlineThresholdCycles !== undefined
        ? clampInt(req.body.offlineThresholdCycles, 1, 10, current.offline_threshold_cycles)
        : current.offline_threshold_cycles;
    const sustainedResourceCycles =
      req.body?.sustainedResourceCycles !== undefined
        ? clampInt(req.body.sustainedResourceCycles, 2, 12, current.sustained_resource_cycles)
        : current.sustained_resource_cycles;
    const diskCriticalPercent =
      req.body?.diskCriticalPercent !== undefined
        ? clampInt(req.body.diskCriticalPercent, 70, 99, current.disk_critical_percent)
        : current.disk_critical_percent;
    const cpuCriticalPercent =
      req.body?.cpuCriticalPercent !== undefined
        ? clampInt(req.body.cpuCriticalPercent, 70, 99, current.cpu_critical_percent)
        : current.cpu_critical_percent;
    const memoryCriticalPercent =
      req.body?.memoryCriticalPercent !== undefined
        ? clampInt(req.body.memoryCriticalPercent, 70, 99, current.memory_critical_percent)
        : current.memory_critical_percent;
    const notifyEnabled =
      req.body?.notifyEnabled !== undefined ? (req.body.notifyEnabled ? 1 : 0) : current.notify_enabled;
    const gchatMentionUserId =
      req.body?.gchatMentionUserId !== undefined
        ? String(req.body.gchatMentionUserId || '').replace(/[^0-9]/g, '').slice(0, 40) || null
        : current.gchat_mention_user_id;

    let encryptedWebhook = current.encrypted_gchat_webhook;
    if (req.body?.clearWebhook === true) {
      encryptedWebhook = null;
    } else if (typeof req.body?.gchatWebhook === 'string' && req.body.gchatWebhook.trim()) {
      const rawUrl = req.body.gchatWebhook.trim();
      if (!isValidGoogleChatWebhook(rawUrl)) {
        throw new HttpError(400, 'URL inválida. Informe um webhook oficial do Google Chat (https://chat.googleapis.com/...).');
      }
      encryptedWebhook = encryptCredential(rawUrl);
    }

    await query(
      `UPDATE server_monitor_settings
          SET monitoring_enabled = ?,
              interval_minutes = ?,
              offline_threshold_cycles = ?,
              sustained_resource_cycles = ?,
              disk_critical_percent = ?,
              cpu_critical_percent = ?,
              memory_critical_percent = ?,
              notify_enabled = ?,
              encrypted_gchat_webhook = ?,
              gchat_mention_user_id = ?
        WHERE id = 'default'`,
      [
        monitoringEnabled,
        intervalMinutes,
        offlineThresholdCycles,
        sustainedResourceCycles,
        diskCriticalPercent,
        cpuCriticalPercent,
        memoryCriticalPercent,
        notifyEnabled,
        encryptedWebhook,
        gchatMentionUserId,
      ]
    );

    await rescheduleServerMonitor();
    const updated = await getMonitorSettingsRaw();
    return ok(res, toSettingsDto(updated));
  })
);

// Testar envio no Google Chat
serverMonitorRoutes.post(
  '/settings/test-webhook',
  audit('server_monitor_settings', 'test_webhook'),
  asyncHandler(async (_req, res) => {
    const settings = await getMonitorSettingsRaw();
    if (!settings.encrypted_gchat_webhook) {
      throw new HttpError(400, 'Nenhum webhook do Google Chat configurado.');
    }
    const webhookUrl = decryptSecret(settings.encrypted_gchat_webhook);
    const mention = settings.gchat_mention_user_id ? `<users/${settings.gchat_mention_user_id}> ` : '';
    await sendGoogleChatMessage(
      webhookUrl,
      `${mention}*TechOps — Teste de Monitoramento de Servidores*\nConexão com o Google Chat validada com sucesso.`
    );
    return ok(res, { sent: true });
  })
);

// Resolver incidente manualmente
serverMonitorRoutes.post(
  '/incidents/:id/resolve',
  audit('server_monitor_incident', 'resolve'),
  asyncHandler(async (req, res) => {
    await ensureServerMonitorTables();
    await query(
      `UPDATE server_monitor_incidents
          SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'open'`,
      [req.params.id]
    );
    return ok(res, { resolved: true });
  })
);
