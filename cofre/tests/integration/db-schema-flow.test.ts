import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { RemoteDatabaseInfo, RemoteDatabaseUser } from '../../src/models/db-schema.model.js';
import { buildTestConfig, createInMemoryAdapterFactory } from '../helpers/test-fixtures.js';

describe('Database Management Full Lifecycle Integration', () => {
  it('completes schema setup, database listing, user CRUD, privileges, lock/unlock and audit logs', async () => {
    const { app, db } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const agent = request.agent(app);

      // 1. Setup inicial
      const setupRes = await agent
        .post('/api/v1/auth/setup')
        .send({
          name: 'Giovani Admin',
          email: 'admin@cofre.local',
          password: 'MasterPassword#2026!',
        })
        .expect(201);

      const csrfToken = setupRes.body.data.csrfToken as string;
      expect(csrfToken).toBeTruthy();
      expect(setupRes.body.data.user.passwordHash).toBeUndefined();

      // 2. Criar schema MySQL
      const createSchemaRes = await agent
        .post('/api/v1/db/schemas')
        .set('X-CSRF-Token', csrfToken)
        .send({
          name: 'Servidor ERP',
          description: 'Instância principal',
          environment: 'production',
          engine: 'mysql',
          host: '127.0.0.1',
          port: 3306,
          rootUsername: 'root',
          rootPassword: 'RootSecretPassword#99',
          sslMode: 'prefer',
          defaultDatabase: '',
        })
        .expect(201);

      const schemaId = createSchemaRes.body.data.id as string;
      expect(createSchemaRes.body.data.hasStoredPassword).toBe(true);
      expect(createSchemaRes.body.data.rootPassword).toBeUndefined();
      expect(createSchemaRes.body.data.encryptedPassword).toBeUndefined();

      // 3. Testar conexão
      const testRes = await agent
        .post(`/api/v1/db/schemas/${schemaId}/test`)
        .set('X-CSRF-Token', csrfToken)
        .expect(200);
      expect(testRes.body.data.connected).toBe(true);

      // 4. Listar bancos do schema
      const dbsRes = await agent.get(`/api/v1/db/schemas/${schemaId}/databases`).expect(200);
      expect(dbsRes.body.data.some((d: RemoteDatabaseInfo) => d.name === 'erp_prod')).toBe(true);

      // 5. Criar usuário no banco erp_prod
      await agent
        .post(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users`)
        .set('X-CSRF-Token', csrfToken)
        .send({
          username: 'relatorios_ro',
          host: '%',
          password: 'UserPass#2026!Secure',
          preset: 'readonly',
          privileges: ['SELECT'],
          connectionLimit: 10,
        })
        .expect(201);

      // 6. Alterar permissões para readwrite em erp_prod e conceder acesso ao segundo banco existente (financeiro_db)
      await agent
        .put(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/relatorios_ro/privileges`)
        .set('X-CSRF-Token', csrfToken)
        .send({
          host: '%',
          preset: 'readwrite',
          privileges: [],
        })
        .expect(200);

      await agent
        .put(`/api/v1/db/schemas/${schemaId}/databases/financeiro_db/users/relatorios_ro/privileges`)
        .set('X-CSRF-Token', csrfToken)
        .send({
          host: '%',
          preset: 'readonly',
          privileges: [],
        })
        .expect(200);

      const serverUsersRes = await agent.get(`/api/v1/db/schemas/${schemaId}/users`).expect(200);
      const serverUser = (
        serverUsersRes.body.data as Array<{ username: string; databases: string[] }>
      ).find((u) => u.username === 'relatorios_ro');
      expect(serverUser?.databases).toContain('erp_prod');
      expect(serverUser?.databases).toContain('financeiro_db');

      // 7. Inativar usuário
      await agent
        .patch(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/relatorios_ro/status`)
        .set('X-CSRF-Token', csrfToken)
        .send({ host: '%', active: false })
        .expect(200);

      const usersAfterLock = await agent
        .get(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users`)
        .expect(200);
      const createdUser = (usersAfterLock.body.data as RemoteDatabaseUser[]).find(
        (u) => u.username === 'relatorios_ro',
      );
      expect(createdUser?.isActive).toBe(false);
      expect(createdUser?.privileges).toContain('INSERT');

      // 8. Alterar senha e limite
      await agent
        .patch(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/relatorios_ro`)
        .set('X-CSRF-Token', csrfToken)
        .send({
          host: '%',
          newPassword: 'NewUserPass#2026!Strong',
          connectionLimit: 25,
        })
        .expect(200);

      // 9. Excluir usuário
      await agent
        .post(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/relatorios_ro/delete`)
        .set('X-CSRF-Token', csrfToken)
        .send({ host: '%' })
        .expect(200);

      // 10. Conferir auditoria sem vazamento de senhas
      const auditRes = await agent.get('/api/v1/db/audit-logs').expect(200);
      const rawAudit = JSON.stringify(auditRes.body.data);
      expect(auditRes.body.data.length).toBeGreaterThanOrEqual(6);
      expect(rawAudit).not.toContain('RootSecretPassword#99');
      expect(rawAudit).not.toContain('UserPass#2026!Secure');
      expect(rawAudit).not.toContain('NewUserPass#2026!Strong');
    } finally {
      db.close();
    }
  });
});
