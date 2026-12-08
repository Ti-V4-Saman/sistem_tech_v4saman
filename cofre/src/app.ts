import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import type { AppConfig } from './config/env.js';
import { ApiKeyController } from './controllers/api-key.controller.js';
import { AuthController } from './controllers/auth.controller.js';
import { DbSchemaController } from './controllers/db-schema.controller.js';
import { VaultController } from './controllers/vault.controller.js';
import { createAuthMiddleware } from './middlewares/auth.middleware.js';
import { createErrorHandlerMiddleware } from './middlewares/error-handler.middleware.js';
import { createRateLimiter } from './middlewares/rate-limit.middleware.js';
import { requestContextMiddleware } from './middlewares/request-context.middleware.js';
import { createSecurityHeadersMiddleware } from './middlewares/security-headers.middleware.js';
import { ApiKeyRepository } from './repositories/api-key.repository.js';
import { DbSchemaRepository } from './repositories/db-schema.repository.js';
import {
  type AdapterFactory,
  createDatabaseEngineAdapter,
} from './repositories/drivers/database-adapter.interface.js';
import { createSqliteDatabase } from './repositories/sqlite.database.js';
import { UserRepository } from './repositories/user.repository.js';
import { VaultRepository } from './repositories/vault.repository.js';
import { createApiKeyRoutes } from './routes/api-key.routes.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createDbSchemaRoutes } from './routes/db-schema.routes.js';
import { createVaultRoutes } from './routes/vault.routes.js';
import { ApiKeyService } from './services/api-key.service.js';
import { AuthService } from './services/auth.service.js';
import { DbSchemaService } from './services/db-schema.service.js';
import { VaultService } from './services/vault.service.js';
import { AppError } from './utils/errors.js';

export interface CreateAppOptions {
  config: AppConfig;
  adapterFactory?: AdapterFactory;
  loginRateLimitMax?: number;
}

export interface CreatedApp {
  app: Express;
  db: DatabaseSync;
  authService: AuthService;
  dbSchemaService: DbSchemaService;
  vaultService: VaultService;
  apiKeyService: ApiKeyService;
}

export function createApp(options: CreateAppOptions): CreatedApp {
  const { config } = options;
  const db = createSqliteDatabase(config.COFRE_DB_PATH);

  const userRepo = new UserRepository(db);
  const schemaRepo = new DbSchemaRepository(db);
  const vaultRepo = new VaultRepository(db);
  const apiKeyRepo = new ApiKeyRepository(db);

  const authService = new AuthService(userRepo);
  const dbSchemaService = new DbSchemaService(
    schemaRepo,
    config,
    options.adapterFactory ?? createDatabaseEngineAdapter,
  );
  const vaultService = new VaultService(vaultRepo, schemaRepo, config);
  const apiKeyService = new ApiKeyService(apiKeyRepo, schemaRepo, config);

  const authController = new AuthController(authService, config);
  const dbSchemaController = new DbSchemaController(dbSchemaService);
  const vaultController = new VaultController(vaultService);
  const apiKeyController = new ApiKeyController(apiKeyService);

  const requireAuth = createAuthMiddleware(authService, config);
  const globalLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 240,
    keyPrefix: 'global',
  });

  const app = express();
  app.disable('x-powered-by');

  app.use(requestContextMiddleware);
  app.use(createSecurityHeadersMiddleware(config));
  app.use(globalLimiter);
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ data: { status: 'ok' } });
  });

  app.use('/api/v1/auth', createAuthRoutes(
      authController,
      requireAuth,
      options.loginRateLimitMax ?? 10,
      Boolean(config.GATEWAY_SHARED_SECRET),
    ));
  app.use('/api/v1/db', createDbSchemaRoutes(dbSchemaController, requireAuth));
  app.use('/api/v1/vault', createVaultRoutes(vaultController, requireAuth));
  app.use('/api/v1/api-keys', createApiKeyRoutes(apiKeyController, requireAuth));

  // Servir build estático do frontend em produção quando dist/web existir
  const webDistDir = path.resolve(process.cwd(), 'dist', 'web');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  app.use((_req, _res, next) => {
    next(new AppError(404, 'ROUTE_NOT_FOUND', 'Recurso não encontrado.'));
  });

  app.use(createErrorHandlerMiddleware(config));

  return { app, db, authService, dbSchemaService, vaultService, apiKeyService };
}
