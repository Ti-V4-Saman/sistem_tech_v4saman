import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { logger } from './utils/logger.js';

const config = loadConfig();
const { app } = createApp({ config });

// Em desenvolvimento escuta apenas em loopback; em Docker (rede interna) usa APP_HOST=0.0.0.0.
app.listen(config.APP_PORT, config.APP_HOST, () => {
  logger.info({
    message: 'cofre_api_started',
    action: 'boot',
    meta: {
      env: config.APP_ENV,
      port: config.APP_PORT,
    },
  });
});
