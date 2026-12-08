import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildTestConfig, createInMemoryAdapterFactory } from '../helpers/test-fixtures.js';

describe('API Keys Vault Lifecycle & Security Controls', () => {
  it('stores encrypted API keys, masks previews, reveals with audit, blocks XSS URLs and prevents IDOR', async () => {
    const { app, db, authService } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const agentA = request.agent(app);
      const setupA = await agentA
        .post('/api/v1/auth/setup')
        .send({
          name: 'Admin A',
          email: 'admin-keys@cofre.local',
          password: 'MasterPassword#2026!',
        })
        .expect(201);
      const csrfA = setupA.body.data.csrfToken as string;

      const syntheticSecret = 'unit_test_provider_value_998877665544332211';

      // Bloqueia URL javascript: contra XSS
      await agentA
        .post('/api/v1/api-keys')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'Chave Invalida',
          provider: 'OpenAI',
          consoleUrl: 'javascript:alert(1)',
          apiKey: syntheticSecret,
        })
        .expect(400);

      // Bloqueia Mass Assignment (campo ownerId extra)
      await agentA
        .post('/api/v1/api-keys')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'Chave Mass Assignment',
          provider: 'OpenAI',
          apiKey: syntheticSecret,
          ownerId: 'outro-id',
        })
        .expect(400);

      // Cria chave válida
      const createdRes = await agentA
        .post('/api/v1/api-keys')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'Agente Comercial Prod',
          provider: 'OpenAI',
          environment: 'production',
          status: 'active',
          envVarName: 'OPENAI_API_KEY',
          consoleUrl: 'https://platform.openai.com/api-keys',
          orgOrProjectId: 'proj_comercial_01',
          apiKey: syntheticSecret,
          notes: 'Limite mensal configurado no painel.',
          expiresAt: '2027-12-31',
          isFavorite: true,
        })
        .expect(201);

      const apiKeyId = createdRes.body.data.id as string;
      expect(createdRes.body.data.keyPreview).toContain('••••••');
      expect(JSON.stringify(createdRes.body.data)).not.toContain(syntheticSecret);

      // Listagem nunca vaza a chave ou notas em texto plano
      const listRes = await agentA.get('/api/v1/api-keys').expect(200);
      const rawList = JSON.stringify(listRes.body.data);
      expect(rawList).not.toContain(syntheticSecret);
      expect(rawList).not.toContain('Limite mensal configurado');

      // Reveal descriptografa chave e notas
      const revealRes = await agentA
        .post(`/api/v1/api-keys/${apiKeyId}/reveal`)
        .set('X-CSRF-Token', csrfA)
        .expect(200);
      expect(revealRes.body.data.apiKey).toBe(syntheticSecret);
      expect(revealRes.body.data.notes).toBe('Limite mensal configurado no painel.');

      // Anti-IDOR: segundo usuário não acessa, revela ou deleta a chave de A
      await authService.createAdditionalUser(
        {
          name: 'Operador B',
          email: 'operador-b@cofre.local',
          password: 'OtherPassword#2026!',
        },
        'operator',
      );
      const agentB = request.agent(app);
      const loginB = await agentB
        .post('/api/v1/auth/login')
        .send({ email: 'operador-b@cofre.local', password: 'OtherPassword#2026!' })
        .expect(200);
      const csrfB = loginB.body.data.csrfToken as string;

      await agentB.get(`/api/v1/api-keys/${apiKeyId}`).expect(404);
      await agentB
        .post(`/api/v1/api-keys/${apiKeyId}/reveal`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);
      await agentB
        .delete(`/api/v1/api-keys/${apiKeyId}`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);

      // Auditoria gravou reveal sem vazar segredo
      const auditRes = await agentA.get('/api/v1/db/audit-logs').expect(200);
      const rawAudit = JSON.stringify(auditRes.body.data);
      expect(rawAudit).toContain('api_key.reveal');
      expect(rawAudit).not.toContain(syntheticSecret);
    } finally {
      db.close();
    }
  });
});
