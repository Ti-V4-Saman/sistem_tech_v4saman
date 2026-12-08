import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { AppError } from '../utils/errors.js';

export function createAuthRoutes(
  controller: AuthController,
  requireAuth: RequestHandler,
  loginLimitMax = 10,
  gatewayMode = false,
): Router {
  const router = Router();

  if (gatewayMode) {
    // Login único: o Cofre não tem cadastro nem login próprios quando embutido no TechOps.
    router.get('/status', (_req, res) => {
      res.status(200).json({ data: { needsSetup: false } });
    });
    const disabled: RequestHandler = (_req, _res, next) => {
      next(new AppError(404, 'ROUTE_NOT_FOUND', 'Recurso não encontrado.'));
    };
    router.post('/setup', disabled);
    router.post('/login', disabled);
    router.get('/me', requireAuth, controller.me);
    router.post('/logout', requireAuth, controller.logout);
    return router;
  }

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: loginLimitMax,
    keyPrefix: 'auth',
  });

  router.get('/status', controller.status);
  router.post('/setup', authRateLimiter, controller.setup);
  router.post('/login', authRateLimiter, controller.login);
  router.get('/me', requireAuth, controller.me);
  router.post('/logout', requireAuth, controller.logout);

  return router;
}
