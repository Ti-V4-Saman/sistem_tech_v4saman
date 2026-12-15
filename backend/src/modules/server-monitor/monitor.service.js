import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../../db/pool.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { createId } from '../../utils/id.js';
import { collectServerMetrics } from './ssh.collector.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = path.resolve(__dirname, '../../../../migrations/014_create_server_monitoring.sql');

const MAX_CONCURRENCY = 3;
const HISTORY_KEEP_HOURS = 14 * 24; // 14 dias de retenção para filtros de período

let tablesReady = false;
let runningCycle = false;
let schedulerTimer = null;

export async function ensureServerMonitorTables() {
  if (tablesReady) return;
  const sql = await fs.readFile(MIGRATION_PATH, 'utf8');
  const cleaned = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  const statements = cleaned
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await query(stmt);
  }
  // Garante índice em checked_at para evitar filesort em GET /overview
  await query(
    `CREATE INDEX idx_server_checks_checked_at ON server_health_checks (checked_at)`
  ).catch(() => {});
  tablesReady = true;
}

export async function getMonitorSettingsRaw() {
  await ensureServerMonitorTables();
  const { rows } = await query(`SELECT * FROM server_monitor_settings WHERE id = 'default' LIMIT 1`);
  if (rows[0]) return rows[0];
  await query(`INSERT IGNORE INTO server_monitor_settings (id) VALUES ('default')`);
  const again = await query(`SELECT * FROM server_monitor_settings WHERE id = 'default' LIMIT 1`);
  return again.rows[0];
}

export function toSettingsDto(row) {
  return {
    monitoringEnabled: Boolean(row.monitoring_enabled),
    intervalMinutes: Number(row.interval_minutes || 5),
    offlineThresholdCycles: Number(row.offline_threshold_cycles || 2),
    sustainedResourceCycles: Number(row.sustained_resource_cycles || 3),
    diskCriticalPercent: Number(row.disk_critical_percent || 92),
    cpuCriticalPercent: Number(row.cpu_critical_percent || 95),
    memoryCriticalPercent: Number(row.memory_critical_percent || 95),
    notifyEnabled: Boolean(row.notify_enabled),
    hasGchatWebhook: Boolean(row.encrypted_gchat_webhook),
    gchatMentionUserId: row.gchat_mention_user_id || '',
    updatedAt: row.updated_at || null,
  };
}

export function toServerDto(row, checks = []) {
  return {
    id: row.id,
    name: row.name,
    dropletId: row.droplet_id || '',
    host: row.host,
    sshPort: Number(row.ssh_port || 22),
    sshUser: row.ssh_user,
    authType: row.auth_type || 'password',
    hasSecret: Boolean(row.encrypted_secret),
    isEnabled: Boolean(row.is_enabled),
    checkDocker: Boolean(row.check_docker),
    notes: row.notes || '',
    status: row.is_enabled ? (row.last_status || 'unknown') : 'paused',
    metrics: {
      cpu: row.last_cpu !== null && row.last_cpu !== undefined ? Number(row.last_cpu) : null,
      memory: row.last_memory !== null && row.last_memory !== undefined ? Number(row.last_memory) : null,
      memoryUsedGb: row.last_memory_used_gb !== null && row.last_memory_used_gb !== undefined ? Number(row.last_memory_used_gb) : null,
      memoryTotalGb: row.last_memory_total_gb !== null && row.last_memory_total_gb !== undefined ? Number(row.last_memory_total_gb) : null,
      disk: row.last_disk !== null && row.last_disk !== undefined ? Number(row.last_disk) : null,
      diskUsedGb: row.last_disk_used_gb !== null && row.last_disk_used_gb !== undefined ? Number(row.last_disk_used_gb) : null,
      diskTotalGb: row.last_disk_total_gb !== null && row.last_disk_total_gb !== undefined ? Number(row.last_disk_total_gb) : null,
      load1m: row.last_load_1m !== null && row.last_load_1m !== undefined ? Number(row.last_load_1m) : null,
      uptimeSeconds: row.last_uptime_seconds !== null && row.last_uptime_seconds !== undefined ? Number(row.last_uptime_seconds) : null,
      latencyMs: row.last_latency_ms !== null && row.last_latency_ms !== undefined ? Number(row.last_latency_ms) : null,
      dockerRunning: row.last_docker_running !== null && row.last_docker_running !== undefined ? Number(row.last_docker_running) : null,
      dockerUnhealthy: Number(row.last_docker_unhealthy || 0),
    },
    lastError: row.last_error || null,
    lastCheckedAt: row.last_checked_at || null,
    consecutive: {
      offline: Number(row.consecutive_offline || 0),
      cpu: Number(row.consecutive_cpu || 0),
      memory: Number(row.consecutive_memory || 0),
      disk: Number(row.consecutive_disk || 0),
      docker: Number(row.consecutive_docker || 0),
    },
    history: checks,
  };
}

export function isValidGoogleChatWebhook(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' && parsed.hostname === 'chat.googleapis.com';
  } catch {
    return false;
  }
}

export async function sendGoogleChatMessage(webhookUrl, text) {
  if (!isValidGoogleChatWebhook(webhookUrl)) {
    throw new Error('URL de webhook inválida. Use um webhook HTTPS oficial do Google Chat (https://chat.googleapis.com/...).');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Google Chat retornou HTTP ${response.status}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function openOrKeepIncident({ serverId, serverName, type, severity, summary, metricValue }) {
  const { rows } = await query(
    `SELECT id, notified FROM server_monitor_incidents
      WHERE server_id = ? AND incident_type = ? AND status = 'open'
      LIMIT 1`,
    [serverId, type]
  );

  if (rows[0]) {
    await query(
      `UPDATE server_monitor_incidents
          SET summary = ?, metric_value = ?, severity = ?
        WHERE id = ?`,
      [summary, metricValue, severity, rows[0].id]
    );
    return { id: rows[0].id, isNew: false, alreadyNotified: Boolean(rows[0].notified) };
  }

  const id = createId();
  await query(
    `INSERT INTO server_monitor_incidents
      (id, server_id, server_name, incident_type, severity, status, summary, metric_value, notified)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, 0)`,
    [id, serverId, serverName, type, severity, summary, metricValue]
  );
  return { id, isNew: true, alreadyNotified: false };
}

async function resolveOpenIncident(serverId, type) {
  const { rows } = await query(
    `SELECT id, summary, notified FROM server_monitor_incidents
      WHERE server_id = ? AND incident_type = ? AND status = 'open'`,
    [serverId, type]
  );
  if (rows.length === 0) return null;

  await query(
    `UPDATE server_monitor_incidents
        SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP
      WHERE server_id = ? AND incident_type = ? AND status = 'open'`,
    [serverId, type]
  );
  return rows.some((r) => Boolean(r.notified)) ? rows[0] : null;
}

async function evaluateServer(server, settings) {
  let secret;
  try {
    secret = decryptSecret(server.encrypted_secret);
  } catch {
    secret = '';
  }

  const result = secret
    ? await collectServerMetrics({
        host: server.host,
        port: server.ssh_port,
        username: server.ssh_user,
        authType: server.auth_type,
        secret,
      })
    : { ok: false, latencyMs: 0, error: 'Credencial SSH ausente ou inválida' };

  const newAlerts = [];
  const recoveredAlerts = [];
  const incidentIdsToNotify = [];

  if (!result.ok) {
    // Falha de coleta / Sem dados = OFFLINE (nunca marca como normal nem resolve alertas)
    const nextOffline = Number(server.consecutive_offline || 0) + 1;

    await query(
      `UPDATE monitored_servers
          SET last_status = 'offline',
              last_latency_ms = ?,
              last_error = ?,
              last_checked_at = CURRENT_TIMESTAMP,
              consecutive_offline = ?
        WHERE id = ?`,
      [result.latencyMs || null, result.error || 'Sem resposta SSH', nextOffline, server.id]
    );

    await query(
      `INSERT INTO server_health_checks
        (id, server_id, status, latency_ms, error_message)
       VALUES (?, ?, 'offline', ?, ?)`,
      [createId(), server.id, result.latencyMs || null, result.error || 'Sem resposta SSH']
    );

    if (nextOffline >= Number(settings.offline_threshold_cycles || 2)) {
      const inc = await openOrKeepIncident({
        serverId: server.id,
        serverName: server.name,
        type: 'offline',
        severity: 'critical',
        summary: `Servidor sem resposta (${nextOffline} checagens seguidas): ${result.error}`,
        metricValue: 'OFFLINE',
      });
      if (!inc.alreadyNotified) {
        incidentIdsToNotify.push(inc.id);
        newAlerts.push(`[OFFLINE] ${server.name} (${server.host}) — ${result.error}`);
      }
    }

    return { serverName: server.name, status: 'offline', newAlerts, recoveredAlerts, incidentIdsToNotify };
  }

  // Coleta válida! Avalia métricas com histerese (anti-pico)
  const m = result.metrics;
  const diskLimit = Number(settings.disk_critical_percent || 92);
  const cpuLimit = Number(settings.cpu_critical_percent || 95);
  const memLimit = Number(settings.memory_critical_percent || 95);
  const sustainedCycles = Number(settings.sustained_resource_cycles || 3);
  const diskCycles = Math.max(2, Number(settings.offline_threshold_cycles || 2));

  const nextOffline = 0;
  const nextDisk = m.diskPercent !== null && m.diskPercent >= diskLimit ? Number(server.consecutive_disk || 0) + 1 : 0;
  const nextCpu = m.cpuPercent !== null && m.cpuPercent >= cpuLimit ? Number(server.consecutive_cpu || 0) + 1 : 0;
  const nextMem = m.memoryPercent !== null && m.memoryPercent >= memLimit ? Number(server.consecutive_memory || 0) + 1 : 0;
  const nextDocker =
    server.check_docker && m.dockerUnhealthy > 0 ? Number(server.consecutive_docker || 0) + 1 : 0;

  // Resolve incidente de offline se voltou a responder com métricas válidas
  const recoveredOffline = await resolveOpenIncident(server.id, 'offline');
  if (recoveredOffline) {
    recoveredAlerts.push(`[ONLINE] ${server.name} (${server.host}) voltou a responder`);
  }

  // Disco crítico persistente
  if (nextDisk >= diskCycles) {
    const inc = await openOrKeepIncident({
      serverId: server.id,
      serverName: server.name,
      type: 'disk',
      severity: 'critical',
      summary: `Disco em ${m.diskPercent.toFixed(1)}% por ${nextDisk} checagens seguidas (limite ${diskLimit}%)`,
      metricValue: `${m.diskPercent.toFixed(1)}%`,
    });
    if (!inc.alreadyNotified) {
      incidentIdsToNotify.push(inc.id);
      newAlerts.push(`[DISCO CRÍTICO] ${server.name} — Disco em ${m.diskPercent.toFixed(1)}%`);
    }
  } else if (nextDisk === 0) {
    const rec = await resolveOpenIncident(server.id, 'disk');
    if (rec) recoveredAlerts.push(`[DISCO OK] ${server.name} — Disco normalizado (${m.diskPercent?.toFixed(1)}%)`);
  }

  // CPU saturada sustentada (ignora picos isolados)
  if (nextCpu >= sustainedCycles) {
    const inc = await openOrKeepIncident({
      serverId: server.id,
      serverName: server.name,
      type: 'cpu',
      severity: 'critical',
      summary: `CPU em ${m.cpuPercent.toFixed(1)}% por ${nextCpu} checagens seguidas (saturação sustentada)`,
      metricValue: `${m.cpuPercent.toFixed(1)}%`,
    });
    if (!inc.alreadyNotified) {
      incidentIdsToNotify.push(inc.id);
      newAlerts.push(`[CPU SATURADA] ${server.name} — CPU em ${m.cpuPercent.toFixed(1)}% por ${nextCpu} ciclos`);
    }
  } else if (nextCpu === 0) {
    const rec = await resolveOpenIncident(server.id, 'cpu');
    if (rec) recoveredAlerts.push(`[CPU OK] ${server.name} — CPU normalizada (${m.cpuPercent?.toFixed(1)}%)`);
  }

  // Memória saturada sustentada (ignora picos isolados)
  if (nextMem >= sustainedCycles) {
    const inc = await openOrKeepIncident({
      serverId: server.id,
      serverName: server.name,
      type: 'memory',
      severity: 'critical',
      summary: `Memória em ${m.memoryPercent.toFixed(1)}% por ${nextMem} checagens seguidas`,
      metricValue: `${m.memoryPercent.toFixed(1)}%`,
    });
    if (!inc.alreadyNotified) {
      incidentIdsToNotify.push(inc.id);
      newAlerts.push(`[MEMÓRIA CRÍTICA] ${server.name} — Memória em ${m.memoryPercent.toFixed(1)}% por ${nextMem} ciclos`);
    }
  } else if (nextMem === 0) {
    const rec = await resolveOpenIncident(server.id, 'memory');
    if (rec) recoveredAlerts.push(`[MEMÓRIA OK] ${server.name} — Memória normalizada (${m.memoryPercent?.toFixed(1)}%)`);
  }

  // Containers Docker em restart/unhealthy persistente
  if (nextDocker >= diskCycles) {
    const inc = await openOrKeepIncident({
      serverId: server.id,
      serverName: server.name,
      type: 'docker',
      severity: 'critical',
      summary: `${m.dockerUnhealthy} container(s) Docker em falha/reiniciando por ${nextDocker} checagens`,
      metricValue: `${m.dockerUnhealthy} em falha`,
    });
    if (!inc.alreadyNotified) {
      incidentIdsToNotify.push(inc.id);
      newAlerts.push(`[DOCKER] ${server.name} — ${m.dockerUnhealthy} container(s) com falha/reiniciando`);
    }
  } else if (nextDocker === 0) {
    const rec = await resolveOpenIncident(server.id, 'docker');
    if (rec) recoveredAlerts.push(`[DOCKER OK] ${server.name} — Containers estabilizados`);
  }

  // Define status visual do quadradinho deste ciclo
  const hasSustainedCritical =
    nextDisk >= diskCycles ||
    nextCpu >= sustainedCycles ||
    nextMem >= sustainedCycles ||
    nextDocker >= diskCycles;
  const hasWarning =
    nextDisk > 0 ||
    nextCpu > 0 ||
    nextMem > 0 ||
    nextDocker > 0 ||
    (m.diskPercent !== null && m.diskPercent >= diskLimit - 7) ||
    (m.cpuPercent !== null && m.cpuPercent >= 85) ||
    (m.memoryPercent !== null && m.memoryPercent >= 85);

  const cycleStatus = hasSustainedCritical ? 'critical' : hasWarning ? 'warning' : 'online';

  await query(
    `UPDATE monitored_servers
        SET last_status = ?,
            last_cpu = ?,
            last_memory = ?,
            last_memory_used_gb = ?,
            last_memory_total_gb = ?,
            last_disk = ?,
            last_disk_used_gb = ?,
            last_disk_total_gb = ?,
            last_load_1m = ?,
            last_uptime_seconds = ?,
            last_latency_ms = ?,
            last_docker_running = ?,
            last_docker_unhealthy = ?,
            last_error = NULL,
            last_checked_at = CURRENT_TIMESTAMP,
            consecutive_offline = ?,
            consecutive_cpu = ?,
            consecutive_memory = ?,
            consecutive_disk = ?,
            consecutive_docker = ?
      WHERE id = ?`,
    [
      cycleStatus,
      m.cpuPercent,
      m.memoryPercent,
      m.memUsedGb,
      m.memTotalGb,
      m.diskPercent,
      m.diskUsedGb,
      m.diskTotalGb,
      m.load1m,
      m.uptimeSeconds,
      result.latencyMs || null,
      m.dockerRunning,
      m.dockerUnhealthy || 0,
      nextOffline,
      nextCpu,
      nextMem,
      nextDisk,
      nextDocker,
      server.id,
    ]
  );

  await query(
    `INSERT INTO server_health_checks
      (id, server_id, status, cpu_percent, memory_percent, disk_percent, load_1m, latency_ms, docker_running, docker_unhealthy)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      createId(),
      server.id,
      cycleStatus,
      m.cpuPercent,
      m.memoryPercent,
      m.diskPercent,
      m.load1m,
      result.latencyMs || null,
      m.dockerRunning,
      m.dockerUnhealthy || 0,
    ]
  );

  return { serverName: server.name, status: cycleStatus, newAlerts, recoveredAlerts, incidentIdsToNotify };
}

async function runWithConcurrency(items, limit, worker) {
  const results = [];
  let index = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      results.push(await worker(current));
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
  return results;
}

export async function runMonitoringCycle({ serverId = null, force = false } = {}) {
  if (runningCycle) return { skipped: true, reason: 'already_running' };
  runningCycle = true;

  try {
    await ensureServerMonitorTables();
    const settings = await getMonitorSettingsRaw();

    if (!force && !settings.monitoring_enabled) {
      return { skipped: true, reason: 'monitoring_disabled' };
    }

    const sql = serverId
      ? `SELECT * FROM monitored_servers WHERE id = ? LIMIT 1`
      : `SELECT * FROM monitored_servers WHERE is_enabled = 1 ORDER BY name ASC`;
    const params = serverId ? [serverId] : [];
    const { rows: servers } = await query(sql, params);

    if (servers.length === 0) {
      return { checked: 0, alertsSent: 0 };
    }

    const outcomes = await runWithConcurrency(servers, MAX_CONCURRENCY, (srv) =>
      evaluateServer(srv, settings)
    );

    const allNewAlerts = outcomes.flatMap((o) => o.newAlerts);
    const allRecovered = outcomes.flatMap((o) => o.recoveredAlerts);
    const incidentIds = outcomes.flatMap((o) => o.incidentIdsToNotify);

    // Notifica no Google Chat SOMENTE quando houver incidente real (sustentado/offline) ou recuperação
    if (
      (allNewAlerts.length > 0 || allRecovered.length > 0) &&
      settings.notify_enabled &&
      settings.encrypted_gchat_webhook
    ) {
      try {
        const webhookUrl = decryptSecret(settings.encrypted_gchat_webhook);
        const nowStr = new Intl.DateTimeFormat('pt-BR', {
          dateStyle: 'short',
          timeStyle: 'medium',
          timeZone: 'America/Sao_Paulo',
        }).format(new Date());

        const lines = [`*TechOps — Monitoramento de Servidores (${nowStr})*`, ''];
        if (allNewAlerts.length > 0) {
          if (settings.gchat_mention_user_id) {
            const cleanId = String(settings.gchat_mention_user_id).replace(/[^0-9]/g, '');
            if (cleanId) lines.push(`Atenção <users/${cleanId}>`);
          }
          lines.push('*Incidentes que exigem análise:*');
          for (const item of allNewAlerts) lines.push(`• ${item}`);
          lines.push('');
        }
        if (allRecovered.length > 0) {
          lines.push('*Servidores normalizados:*');
          for (const item of allRecovered) lines.push(`• ${item}`);
        }

        await sendGoogleChatMessage(webhookUrl, lines.join('\n'));

        for (const incId of incidentIds) {
          await query(
            `UPDATE server_monitor_incidents SET notified = 1, notified_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [incId]
          );
        }
      } catch (notifyErr) {
        console.error('[server-monitor] falha ao notificar Google Chat:', notifyErr.message);
      }
    }

    // Limpeza de histórico antigo (> 72h)
    await query(
      `DELETE FROM server_health_checks WHERE checked_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR)`,
      [HISTORY_KEEP_HOURS]
    ).catch(() => {});

    return {
      checked: servers.length,
      newAlerts: allNewAlerts.length,
      recovered: allRecovered.length,
    };
  } finally {
    runningCycle = false;
  }
}

export async function rescheduleServerMonitor() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  try {
    await ensureServerMonitorTables();
    const settings = await getMonitorSettingsRaw();
    const minutes = Math.max(1, Math.min(60, Number(settings.interval_minutes || 5)));
    schedulerTimer = setInterval(() => {
      runMonitoringCycle().catch((err) => {
        console.error('[server-monitor] erro no ciclo agendado:', err.message);
      });
    }, minutes * 60_000);
    schedulerTimer.unref?.();
    console.log(`[server-monitor] Agendamento ativo a cada ${minutes} min (habilitado: ${Boolean(settings.monitoring_enabled)}).`);
  } catch (err) {
    console.error('[server-monitor] erro ao iniciar scheduler:', err.message);
  }
}

export function encryptCredential(plain) {
  return encryptSecret(String(plain || ''));
}
