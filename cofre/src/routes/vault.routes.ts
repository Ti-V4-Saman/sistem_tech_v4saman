import { Router, type RequestHandler } from 'express';
import type { VaultController } from '../controllers/vault.controller.js';

export function createVaultRoutes(
  controller: VaultController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/apps', controller.listApps);
  router.post('/apps', controller.createApp);
  router.get('/apps/:appId', controller.getApp);
  router.put('/apps/:appId', controller.updateApp);
  router.delete('/apps/:appId', controller.deleteApp);

  router.get('/apps/:appId/credentials', controller.listCredentials);
  router.post('/apps/:appId/credentials', controller.createCredential);

  router.put('/credentials/:credentialId', controller.updateCredential);
  router.delete('/credentials/:credentialId', controller.deleteCredential);
  router.post('/credentials/:credentialId/reveal', controller.revealCredential);

  return router;
}
