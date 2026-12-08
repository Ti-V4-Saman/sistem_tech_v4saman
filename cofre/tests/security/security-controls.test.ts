import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildTestConfig, createInMemoryAdapterFactory } from '../helpers/test-fixtures.js';

describe('Security Negative Test Suite (OWASP / Anti-IDOR / CSRF / Rate Limit)', () => {
  it('enforces authentication (401), CSRF (403) and session revocation on logout', async () => {
    const { app, db } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      // Sem autenticação -> 401
      await request(app).get('/api/v1/db/schemas').expect(401);

      const agent = request.agent(app);
      const setupRes = await agent
        .post('/api/v1/auth/setup')
        .send({
          name: 'Admin A',
          email: 'admin-a@cofre.local',
          password: 'StrongPassword#2026',
        })
        .expect(201);

      const csrfToken = setupRes.body.data.csrfToken as string;

      // Mutação sem header CSRF -> 403
      await agent
        .post('/api/v1/db/schemas')
        .send({
          name: 'Sem CSRF',
          environment: 'development',
          engine: 'mysql',
          host: '127.0.0.1',
          port: 3306,
          rootUsername: 'root',
          rootPassword: 'root-password-123',
          sslMode: 'disabled',
        })
        .expect(403);

      // Logout revoga sessão no servidor
      await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', csrfToken).expect(200);
      await agent.get('/api/v1/db/schemas').expect(401);
    } finally {
      db.close();
    }
  });

  it('prevents IDOR / BOLA between two distinct Cofre users', async () => {
    const { app, db, authService } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const agentA = request.agent(app);
      const setupA = await agentA
        .post('/api/v1/auth/setup')
        .send({
          name: 'Usuario A',
          email: 'user-a@cofre.local',
          password: 'StrongPasswordA#2026',
        })
        .expect(201);
      const csrfA = setupA.body.data.csrfToken as string;

      // Cria um segundo operador para testar isolamento
      await authService.createAdditionalUser(
        {
          name: 'Usuario B',
          email: 'user-b@cofre.local',
          password: 'StrongPasswordB#2026',
        },
        'operator',
      );

      const schemaRes = await agentA
        .post('/api/v1/db/schemas')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'Cofre Privado A',
          environment: 'production',
          engine: 'postgres',
          host: '10.0.0.10',
          port: 5432,
          rootUsername: 'postgres',
          rootPassword: 'PgRootSecret#2026',
          sslMode: 'require',
        })
        .expect(201);

      const schemaIdA = schemaRes.body.data.id as string;

      const agentB = request.agent(app);
      const loginB = await agentB
        .post('/api/v1/auth/login')
        .send({
          email: 'user-b@cofre.local',
          password: 'StrongPasswordB#2026',
        })
        .expect(200);
      const csrfB = loginB.body.data.csrfToken as string;

      // Usuário B não consegue ver, testar, editar ou apagar o schema de A
      await agentB.get(`/api/v1/db/schemas/${schemaIdA}`).expect(404);
      await agentB.get(`/api/v1/db/schemas/${schemaIdA}/databases`).expect(404);
      await agentB
        .post(`/api/v1/db/schemas/${schemaIdA}/test`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);
      await agentB
        .delete(`/api/v1/db/schemas/${schemaIdA}`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);
    } finally {
      db.close();
    }
  });

  it('blocks Mass Assignment, SQL injection payloads, SSRF cloud metadata and protected account tampering', async () => {
    const { app, db } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const agent = request.agent(app);
      const setup = await agent
        .post('/api/v1/auth/setup')
        .send({
          name: 'Admin',
          email: 'sec@cofre.local',
          password: 'StrongPassword#2026',
        })
        .expect(201);
      const csrf = setup.body.data.csrfToken as string;

      // Mass assignment: campos extras como ownerId / role devem ser rejeitados pelo schema strict
      await agent
        .post('/api/v1/db/schemas')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Schema Hack',
          environment: 'production',
          engine: 'mysql',
          host: '127.0.0.1',
          port: 3306,
          rootUsername: 'root',
          rootPassword: 'RootPassword#2026',
          sslMode: 'disabled',
          ownerId: 'outro-usuario',
        })
        .expect(400);

      // Bloqueio SSRF para endpoint de metadata de cloud
      await agent
        .post('/api/v1/db/schemas')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'SSRF Test',
          environment: 'production',
          engine: 'mysql',
          host: '169.254.169.254',
          port: 3306,
          rootUsername: 'root',
          rootPassword: 'RootPassword#2026',
          sslMode: 'disabled',
        })
        .expect(400);

      // Cria schema válido
      const created = await agent
        .post('/api/v1/db/schemas')
        .set('X-CSRF-Token', csrf)
        .send({
          name: 'Servidor Prod',
          environment: 'production',
          engine: 'mysql',
          host: '127.0.0.1',
          port: 3306,
          rootUsername: 'root',
          rootPassword: 'RootPassword#2026',
          sslMode: 'disabled',
        })
        .expect(201);
      const schemaId = created.body.data.id as string;

      // SQLi no nome de usuário -> 400
      await agent
        .post(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users`)
        .set('X-CSRF-Token', csrf)
        .send({
          username: "evil'; DROP DATABASE erp_prod;--",
          host: '%',
          password: 'StrongPassword#2026',
          preset: 'readonly',
        })
        .expect(400);

      // Tentativa de inativar ou excluir conta root -> 403 PROTECTED_ACCOUNT
      await agent
        .patch(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/root/status`)
        .set('X-CSRF-Token', csrf)
        .send({ host: '%', active: false })
        .expect(403);

      await agent
        .post(`/api/v1/db/schemas/${schemaId}/databases/erp_prod/users/root/delete`)
        .set('X-CSRF-Token', csrf)
        .send({ host: '%' })
        .expect(403);
    } finally {
      db.close();
    }
  });

  it('sets mandatory security headers and enforces login rate limiting (429)', async () => {
    const { app, db } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
      loginRateLimitMax: 3,
    });

    try {
      const healthRes = await request(app).get('/api/health').expect(200);
      expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
      expect(healthRes.headers['x-frame-options']).toBe('DENY');
      expect(healthRes.headers['referrer-policy']).toBe('no-referrer');
      expect(healthRes.headers['cache-control']).toContain('no-store');
      expect(healthRes.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(healthRes.headers['x-powered-by']).toBeUndefined();

      for (let i = 0; i < 3; i++) {
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'naoexiste@cofre.local', password: 'errada' })
          .expect(401);
      }

      const rateLimited = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'naoexiste@cofre.local', password: 'errada' })
        .expect(429);

      expect(rateLimited.headers['retry-after']).toBeDefined();
    } finally {
      db.close();
    }
  });
});
