import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildTestConfig, createInMemoryAdapterFactory } from '../helpers/test-fixtures.js';

const SECRET = 'g'.repeat(48);

function buildGatewayApp() {
  return createApp({
    config: buildTestConfig({ GATEWAY_SHARED_SECRET: SECRET }),
    adapterFactory: createInMemoryAdapterFactory(),
  });
}

describe('Modo m\u00f3dulo (login \u00fanico via gateway TechOps)', () => {
  it('rejeita acesso sem segredo, com segredo errado ou sem identidade', async () => {
    const { app, db } = buildGatewayApp();
    try {
      await request(app).get('/api/v1/db/schemas').expect(401);
      await request(app)
        .get('/api/v1/db/schemas')
        .set('x-gateway-secret', 'x'.repeat(48))
        .set('x-gateway-user-email', 'admin@v4company.com')
        .expect(401);
      await request(app).get('/api/v1/db/schemas').set('x-gateway-secret', SECRET).expect(401);
    } finally {
      db.close();
    }
  });

  it('autentica via gateway, provisiona o usu\u00e1rio e isola dados por dono', async () => {
    const { app, db } = buildGatewayApp();
    try {
      const asUser = (email: string) =>
        request(app)
          .get('/api/v1/auth/me')
          .set('x-gateway-secret', SECRET)
          .set('x-gateway-user-email', email)
          .set('x-gateway-user-name', encodeURIComponent('Jo\u00e3o Admin'));

      const first = await asUser('joao@v4company.com').expect(200);
      expect(first.body.data.user.email).toBe('joao@v4company.com');
      expect(first.body.data.user.name).toBe('Jo\u00e3o Admin');

      const again = await asUser('JOAO@v4company.com').expect(200);
      expect(again.body.data.user.id).toBe(first.body.data.user.id);

      const other = await asUser('maria@v4company.com').expect(200);
      expect(other.body.data.user.id).not.toBe(first.body.data.user.id);
    } finally {
      db.close();
    }
  });

  it('desativa login e cadastro pr\u00f3prios do Cofre', async () => {
    const { app, db } = buildGatewayApp();
    try {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'a@b.com', password: 'whatever-password' })
        .expect(404);
      await request(app)
        .post('/api/v1/auth/setup')
        .send({ name: 'Admin', email: 'a@b.com', password: 'StrongPassword#2026' })
        .expect(404);
      const status = await request(app).get('/api/v1/auth/status').expect(200);
      expect(status.body.data.needsSetup).toBe(false);
    } finally {
      db.close();
    }
  });

  it('compartilha o cofre entre super-admins quando SHARED_VAULT_OWNER_EMAIL está definido e audita o operador real', async () => {
    const { app, db } = createApp({
      config: buildTestConfig({
        GATEWAY_SHARED_SECRET: SECRET,
        SHARED_VAULT_OWNER_EMAIL: 'giovani.maia@v4company.com',
      }),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const headersFor = (email: string, name: string) => ({
        'x-gateway-secret': SECRET,
        'x-gateway-user-email': email,
        'x-gateway-user-name': encodeURIComponent(name),
      });

      // Giovani cria um app no cofre
      await request(app)
        .post('/api/v1/vault/apps')
        .set(headersFor('giovani.maia@v4company.com', 'Giovani Maia'))
        .send({ name: 'Painel AWS', category: 'infra', url: 'https://aws.amazon.com', description: '' })
        .expect(201);

      // TI BH enxerga o mesmo app criado por Giovani
      const listRes = await request(app)
        .get('/api/v1/vault/apps')
        .set(headersFor('ti.bh@v4company.com', 'TI BH'))
        .expect(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].name).toBe('Painel AWS');

      // TI BH cria outro app e auditoria registra o e-mail real (ti.bh@v4company.com)
      await request(app)
        .post('/api/v1/vault/apps')
        .set(headersFor('ti.bh@v4company.com', 'TI BH'))
        .send({ name: 'Stripe Prod', category: 'finance', url: 'https://stripe.com', description: '' })
        .expect(201);

      const auditRes = await request(app)
        .get('/api/v1/db/audit-logs?limit=10')
        .set(headersFor('giovani.maia@v4company.com', 'Giovani Maia'))
        .expect(200);
      const actors = auditRes.body.data.map((entry: { actorEmail: string }) => entry.actorEmail);
      expect(actors).toContain('giovani.maia@v4company.com');
      expect(actors).toContain('ti.bh@v4company.com');
    } finally {
      db.close();
    }
  });
});
