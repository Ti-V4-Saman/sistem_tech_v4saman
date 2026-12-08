import { Router, type RequestHandler } from 'express';
import type { DbSchemaController } from '../controllers/db-schema.controller.js';

export function createDbSchemaRoutes(
  controller: DbSchemaController,
  requireAuth: RequestHandler,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/metadata/privileges', controller.privilegeMetadata);
  router.get('/utils/generate-password', controller.generatePassword);
  router.get('/audit-logs', controller.listAuditLogs);

  router.get('/schemas', controller.listSchemas);
  router.post('/schemas', controller.createSchema);
  router.get('/schemas/:schemaId', controller.getSchema);
  router.put('/schemas/:schemaId', controller.updateSchema);
  router.delete('/schemas/:schemaId', controller.deleteSchema);
  router.post('/schemas/:schemaId/test', controller.testConnection);

  router.get('/schemas/:schemaId/databases', controller.listDatabases);
  router.get('/schemas/:schemaId/users', controller.listServerUsers);
  router.get('/schemas/:schemaId/databases/:databaseName/users', controller.listDatabaseUsers);
  router.post('/schemas/:schemaId/databases/:databaseName/users', controller.createDatabaseUser);
  router.patch(
    '/schemas/:schemaId/databases/:databaseName/users/:username',
    controller.updateDatabaseUser,
  );
  router.patch(
    '/schemas/:schemaId/databases/:databaseName/users/:username/status',
    controller.toggleDatabaseUserStatus,
  );
  router.put(
    '/schemas/:schemaId/databases/:databaseName/users/:username/privileges',
    controller.updateDatabaseUserPrivileges,
  );
  router.post(
    '/schemas/:schemaId/databases/:databaseName/users/:username/delete',
    controller.deleteDatabaseUser,
  );

  return router;
}
