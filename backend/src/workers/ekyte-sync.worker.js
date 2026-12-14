import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { triggerSync } = require('../../../api-ekyte/src/module.js');

const mode = process.argv[2] || 'HOURLY';

triggerSync(mode)
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error(`[ekyte-worker] Falha na sincronização (${mode}):`, err?.message || err);
    process.exit(1);
  });
