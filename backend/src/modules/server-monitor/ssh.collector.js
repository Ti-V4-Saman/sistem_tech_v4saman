import { Client as SshClient } from 'ssh2';

/**
 * Coletor SSH de métricas de servidor em uma única conexão.
 *
 * - Usa 2 amostras de `/proc/stat` separadas por 400ms para CPU real (nunca média desde o boot).
 * - Usa `/proc/meminfo` (`MemAvailable`) para memória real, sem inflar com cache recuperável.
 * - Coleta disco (`df -B1 /`), load average (`/proc/loadavg`), uptime (`/proc/uptime`)
 *   e saúde de containers Docker (running vs restarting/unhealthy) quando Docker existe.
 * - Qualquer falha de conexão, timeout ou ausência de métricas retorna `ok: false` com
 *   `status: 'offline'` (nunca mascara falta de dados como servidor saudável).
 */

const SSH_CONNECT_TIMEOUT_MS = 12_000;
const SSH_EXEC_TIMEOUT_MS = 15_000;

const COLLECT_COMMAND = [
  'LC_ALL=C sh -c \'',
  'read _ u1 n1 s1 i1 w1 q1 sq1 st1 _ < /proc/stat; ',
  'sleep 0.4; ',
  'read _ u2 n2 s2 i2 w2 q2 sq2 st2 _ < /proc/stat; ',
  'echo "CPU1:$u1 $n1 $s1 $i1 $w1 $q1 $sq1 $st1"; ',
  'echo "CPU2:$u2 $n2 $s2 $i2 $w2 q2 sq2 st2"; ',
  'awk "/^MemTotal:/{t=\\$2} /^MemAvailable:/{a=\\$2} /^MemFree:/{f=\\$2} END{printf \\"MEM:%s %s %s\\\\n\\", t+0, a+0, f+0}" /proc/meminfo; ',
  'df -B1 / 2>/dev/null | awk "NR==2{printf \\"DISK:%s %s\\\\n\\", \\$2, \\$3}"; ',
  'read l1 l5 l15 _ < /proc/loadavg; echo "LOAD:$l1 $l5 $l15"; ',
  'read up _ < /proc/uptime; echo "UPTIME:$up"; ',
  'if command -v docker >/dev/null 2>&1; then ',
  '  run=$(docker ps -q 2>/dev/null | wc -l | tr -d " "); ',
  '  bad=$(docker ps --filter "status=restarting" -q 2>/dev/null | wc -l | tr -d " "); ',
  '  unh=$(docker ps --filter "health=unhealthy" -q 2>/dev/null | wc -l | tr -d " "); ',
  '  echo "DOCKER:$run $((bad + unh))"; ',
  'else echo "DOCKER:-1 0"; fi',
  '\'',
].join('');

function parseCpu(line1, line2) {
  if (!line1 || !line2) return null;
  const a = line1.trim().split(/\s+/).map(Number);
  const b = line2.trim().split(/\s+/).map(Number);
  if (a.length < 4 || b.length < 4 || a.some(Number.isNaN) || b.some(Number.isNaN)) {
    return null;
  }
  const idle1 = (a[3] || 0) + (a[4] || 0);
  const idle2 = (b[3] || 0) + (b[4] || 0);
  const total1 = a.reduce((acc, v) => acc + (v || 0), 0);
  const total2 = b.reduce((acc, v) => acc + (v || 0), 0);
  const totalDelta = total2 - total1;
  const idleDelta = idle2 - idle1;
  if (totalDelta <= 0) return 0;
  const pct = ((totalDelta - idleDelta) / totalDelta) * 100;
  return Number(Math.max(0, Math.min(100, pct)).toFixed(2));
}

function parseOutput(stdout) {
  const map = {};
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const idx = rawLine.indexOf(':');
    if (idx <= 0) continue;
    const key = rawLine.slice(0, idx).trim();
    const val = rawLine.slice(idx + 1).trim();
    map[key] = val;
  }

  const cpuPercent = parseCpu(map.CPU1, map.CPU2);

  let memTotalGb = null;
  let memUsedGb = null;
  let memoryPercent = null;
  if (map.MEM) {
    const [totalKb, availKb, freeKb] = map.MEM.split(/\s+/).map(Number);
    if (totalKb > 0) {
      const effectiveAvail = availKb > 0 ? availKb : freeKb;
      const usedKb = Math.max(0, totalKb - effectiveAvail);
      memTotalGb = Number((totalKb / (1024 * 1024)).toFixed(2));
      memUsedGb = Number((usedKb / (1024 * 1024)).toFixed(2));
      memoryPercent = Number(((usedKb / totalKb) * 100).toFixed(2));
    }
  }

  let diskTotalGb = null;
  let diskUsedGb = null;
  let diskPercent = null;
  if (map.DISK) {
    const [totalBytes, usedBytes] = map.DISK.split(/\s+/).map(Number);
    if (totalBytes > 0 && !Number.isNaN(usedBytes)) {
      diskTotalGb = Number((totalBytes / (1024 * 1024 * 1024)).toFixed(2));
      diskUsedGb = Number((usedBytes / (1024 * 1024 * 1024)).toFixed(2));
      diskPercent = Number(((usedBytes / totalBytes) * 100).toFixed(2));
    }
  }

  let load1m = null;
  if (map.LOAD) {
    const first = Number(map.LOAD.split(/\s+/)[0]);
    if (Number.isFinite(first)) load1m = Number(first.toFixed(2));
  }

  let uptimeSeconds = null;
  if (map.UPTIME) {
    const up = Math.floor(Number(map.UPTIME));
    if (Number.isFinite(up) && up >= 0) uptimeSeconds = up;
  }

  let dockerRunning = null;
  let dockerUnhealthy = 0;
  if (map.DOCKER) {
    const [run, bad] = map.DOCKER.split(/\s+/).map(Number);
    if (Number.isFinite(run) && run >= 0) {
      dockerRunning = run;
      dockerUnhealthy = Number.isFinite(bad) && bad >= 0 ? bad : 0;
    }
  }

  return {
    cpuPercent,
    memoryPercent,
    memUsedGb,
    memTotalGb,
    diskPercent,
    diskUsedGb,
    diskTotalGb,
    load1m,
    uptimeSeconds,
    dockerRunning,
    dockerUnhealthy,
  };
}

function classifySshError(err) {
  const msg = String(err?.message || err || 'Erro de conexão SSH');
  if (/Timed out|ETIMEDOUT/i.test(msg)) return 'Timeout na conexão SSH (servidor não respondeu)';
  if (/ECONNREFUSED/i.test(msg)) return 'Conexão SSH recusada na porta configurada';
  if (/EHOSTUNREACH|ENETUNREACH/i.test(msg)) return 'Servidor inacessível na rede';
  if (/All configured authentication methods failed/i.test(msg)) return 'Falha de autenticação SSH (usuário/senha ou chave inválidos)';
  if (/Unsupported key format|Cannot parse privateKey/i.test(msg)) return 'Chave privada SSH inválida';
  return msg.slice(0, 220);
}

export function collectServerMetrics({ host, port = 22, username, authType = 'password', secret }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const conn = new SshClient();
    let settled = false;
    let execTimer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (execTimer) clearTimeout(execTimer);
      try {
        conn.end();
      } catch {
        // ignore close errors
      }
      resolve(result);
    };

    const connectConfig = {
      host: String(host || '').trim(),
      port: Number(port) || 22,
      username: String(username || 'root').trim(),
      readyTimeout: SSH_CONNECT_TIMEOUT_MS,
      tryKeyboard: false,
    };

    if (authType === 'private_key') {
      connectConfig.privateKey = String(secret || '');
    } else {
      connectConfig.password = String(secret || '');
    }

    conn.on('error', (err) => {
      finish({
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: classifySshError(err),
      });
    });

    conn.on('ready', () => {
      const connectLatencyMs = Date.now() - startedAt;
      execTimer = setTimeout(() => {
        finish({
          ok: false,
          latencyMs: Date.now() - startedAt,
          error: 'Timeout ao coletar métricas via SSH',
        });
      }, SSH_EXEC_TIMEOUT_MS);

      conn.exec(COLLECT_COMMAND, (execErr, stream) => {
        if (execErr) {
          finish({
            ok: false,
            latencyMs: Date.now() - startedAt,
            error: classifySshError(execErr),
          });
          return;
        }

        let stdout = '';
        let stderr = '';

        stream.on('data', (chunk) => {
          stdout += chunk.toString('utf8');
        });
        stream.stderr.on('data', (chunk) => {
          stderr += chunk.toString('utf8');
        });
        stream.on('close', () => {
          const metrics = parseOutput(stdout);
          const hasCoreMetrics =
            metrics.cpuPercent !== null ||
            metrics.memoryPercent !== null ||
            metrics.diskPercent !== null;

          if (!hasCoreMetrics) {
            finish({
              ok: false,
              latencyMs: connectLatencyMs,
              error: stderr.trim()
                ? `Sem métricas válidas: ${stderr.trim().slice(0, 180)}`
                : 'Servidor respondeu sem métricas válidas (sem dados)',
            });
            return;
          }

          finish({
            ok: true,
            latencyMs: connectLatencyMs,
            metrics,
            error: null,
          });
        });
      });
    });

    try {
      conn.connect(connectConfig);
    } catch (err) {
      finish({
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: classifySshError(err),
      });
    }
  });
}
