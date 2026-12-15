import { createRequire } from 'module';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import cron from 'node-cron';
import { env } from './config/env.js';
import { createApp } from './http/app.js';
import { bootstrapAccessModel } from './modules/users/profile.service.js';
import { syncExternalData } from './modules/integrations/sync.service.js';
import { rescheduleServerMonitor } from './modules/server-monitor/monitor.service.js';
import { rescheduleFinancialAlerts } from './modules/financial/financial.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EKYTE_WORKER_PATH = path.resolve(__dirname, './workers/ekyte-sync.worker.js');
const require = createRequire(import.meta.url);
const {
  initSchema,
  normalizeTicketDataInDb,
  getPool,
} = require('../../api-ekyte/src/module.js');

let ekyteWorkerRunning = false;
function runEkyteSyncInWorker(mode = 'HOURLY') {
  if (ekyteWorkerRunning) {
    console.log(`[ekyte-bi] Sincronização (${mode}) ignorada pois já existe uma em andamento.`);
    return;
  }
  ekyteWorkerRunning = true;
  const child = fork(EKYTE_WORKER_PATH, [mode], { stdio: 'inherit' });
  child.on('exit', () => {
    ekyteWorkerRunning = false;
  });
  child.on('error', (err) => {
    ekyteWorkerRunning = false;
    console.error(`[ekyte-bi] Erro ao iniciar worker (${mode}):`, err.message);
  });
}

const app = createApp();

app.listen(env.port, async () => {
  console.log(`TechOps API running on http://localhost:${env.port}`);

  try {
    console.log('[bootstrap] Inicializando modelo de acessos e permissões no banco...');
    await bootstrapAccessModel();
    console.log('[bootstrap] Modelo de acessos carregado com sucesso.');
  } catch (err) {
    console.error('[bootstrap] Erro ao inicializar modelo de acessos:', err.message);
  }

  // Inicialização e agendamento do módulo eKyte BI (Time BRIU)
  try {
    console.log('[ekyte-bi] Inicializando tabelas e normalizações no banco ekyte_bi...');
    await initSchema();
    await normalizeTicketDataInDb();
    console.log('[ekyte-bi] Banco ekyte_bi inicializado com sucesso.');

    const ekyteCron = process.env.SYNC_CRON || '0 * * * *';
    cron.schedule(ekyteCron, () => {
      console.log(`[ekyte-bi] Disparando coleta agendada horária em worker isolado (${ekyteCron})...`);
      runEkyteSyncInWorker('HOURLY');
    });
    console.log(`[ekyte-bi] Coleta horária do eKyte agendada para rodar (${ekyteCron}).`);

    // Verificação de sincronização no startup se não houver recente
    if (process.env.EKYTE_API_KEY) {
      try {
        const pool = getPool();
        const [recentRuns] = await pool.query(`
          SELECT id, finished_at
          FROM sync_runs
          WHERE status = 'SUCCESS'
            AND finished_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 50 MINUTE)
          ORDER BY id DESC
          LIMIT 1
        `);

        if (recentRuns.length === 0) {
          console.log('[ekyte-bi] Nenhuma sincronização recente encontrada. Iniciando primeira coleta em worker isolado...');
          runEkyteSyncInWorker('STARTUP');
        } else {
          console.log(`[ekyte-bi] Última sincronização recente (#${recentRuns[0].id}) encontrada. Próxima coleta no ciclo de 1h.`);
        }
      } catch (checkErr) {
        console.warn('[ekyte-bi] Aviso ao verificar syncs recentes:', checkErr.message);
      }
    } else {
      console.warn('[ekyte-bi] Aviso: EKYTE_API_KEY não definida no .env');
    }
  } catch (ekyteErr) {
    console.error('[ekyte-bi] Erro ao inicializar módulo eKyte BI:', ekyteErr.message);
  }

  // Inicializa o scheduler de monitoramento de servidores/droplets
  await rescheduleServerMonitor();

  // Inicializa o alerta diário de vencimentos do módulo Financeiro
  await rescheduleFinancialAlerts();

  // Sincronização em segundo plano das integrações (com trava anti-sobreposição, a cada 3 minutos)
  const externalSyncMs = Math.max(60_000, Number(process.env.EXTERNAL_SYNC_INTERVAL_MS || 3 * 60 * 1000));
  let externalSyncRunning = false;
  console.log(`[sync] Iniciando agendamento de sincronização (${Math.round(externalSyncMs / 1000)}s)...`);
  setInterval(async () => {
    if (externalSyncRunning) return;
    externalSyncRunning = true;
    try {
      await syncExternalData();
    } catch (err) {
      console.error('[sync] Erro na sincronização automática:', err.message);
    } finally {
      externalSyncRunning = false;
    }
  }, externalSyncMs);
});
