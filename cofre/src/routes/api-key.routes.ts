import { Router, type RequestHandler } from 'express';
import type { ApiKeyController } from '../controllers/api-key.controller.js';

export function createApiKeyRoutes(
  controller: ApiKeyController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:apiKeyId', controller.get);
  router.put('/:apiKeyId', controller.update);
  router.delete('/:apiKeyId', controller.remove);
  router.post('/:apiKeyId/reveal', controller.reveal);

  return router;
}
