import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildTestConfig, createInMemoryAdapterFactory } from '../helpers/test-fixtures.js';

describe('Vault Apps & Credentials Lifecycle + Security Controls', () => {
  it('manages apps, credentials, mandatory 2FA location, reveal with TOTP, anti-IDOR and XSS URL blocking', async () => {
    const { app, db, authService } = createApp({
      config: buildTestConfig(),
      adapterFactory: createInMemoryAdapterFactory(),
    });

    try {
      const agentA = request.agent(app);
      const setupA = await agentA
        .post('/api/v1/auth/setup')
        .send({
          name: 'Giovani',
          email: 'giovani@cofre.local',
          password: 'MasterVaultPassword#2026',
        })
        .expect(201);
      const csrfA = setupA.body.data.csrfToken as string;

      // Bloqueia URL javascript: contra XSS
      await agentA
        .post('/api/v1/vault/apps')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'Malicious',
          url: 'javascript:alert(1)',
          category: 'other',
        })
        .expect(400);

      // Cria app válido
      const appRes = await agentA
        .post('/api/v1/vault/apps')
        .set('X-CSRF-Token', csrfA)
        .send({
          name: 'AWS Console',
          url: 'https://console.aws.amazon.com',
          category: 'infra',
          description: 'Conta principal de produção',
          isFavorite: true,
        })
        .expect(201);

      const appId = appRes.body.data.id as string;

      // Exige "onde está o código" quando hasTwoFactor = true
      await agentA
        .post(`/api/v1/vault/apps/${appId}/credentials`)
        .set('X-CSRF-Token', csrfA)
        .send({
          label: 'Root AWS',
          login: 'infra@empresa.com',
          password: 'AwsSuperSecretPassword!99',
          hasTwoFactor: true,
          twoFactorType: 'authenticator_app',
          twoFactorLocation: '',
        })
        .expect(400);

      // Cria credencial completa com 2FA + localização + segredo TOTP + observações
      const credRes = await agentA
        .post(`/api/v1/vault/apps/${appId}/credentials`)
        .set('X-CSRF-Token', csrfA)
        .send({
          label: 'Admin Produção',
          url: 'https://123456789012.signin.aws.amazon.com/console',
          login: 'infra@empresa.com',
          password: 'AwsSuperSecretPassword!99',
          notes: 'PIN de aprovação: 4829',
          hasTwoFactor: true,
          twoFactorType: 'authenticator_app',
          twoFactorLocation: 'Google Authenticator no celular corporativo do Giovani',
          twoFactorSecret: 'JBSWY3DPEHPK3PXP',
        })
        .expect(201);

      const credId = credRes.body.data.id as string;

      // Listagem NÃO pode vazar senha, notas nem segredo 2FA em texto plano
      const listRes = await agentA.get(`/api/v1/vault/apps/${appId}/credentials`).expect(200);
      const rawList = JSON.stringify(listRes.body.data);
      expect(rawList).not.toContain('AwsSuperSecretPassword!99');
      expect(rawList).not.toContain('PIN de aprovação: 4829');
      expect(rawList).not.toContain('JBSWY3DPEHPK3PXP');
      expect(listRes.body.data[0].hasTwoFactor).toBe(true);
      expect(listRes.body.data[0].twoFactorLocation).toBe(
        'Google Authenticator no celular corporativo do Giovani',
      );

      // Reveal descriptografa senha, notas e gera código TOTP de 6 dígitos
      const revealRes = await agentA
        .post(`/api/v1/vault/credentials/${credId}/reveal`)
        .set('X-CSRF-Token', csrfA)
        .expect(200);
      expect(revealRes.body.data.password).toBe('AwsSuperSecretPassword!99');
      expect(revealRes.body.data.notes).toBe('PIN de aprovação: 4829');
      expect(revealRes.body.data.totpCode).toMatch(/^\d{6}$/);

      // Anti-IDOR: segundo usuário não consegue listar, editar, revelar ou excluir o app/senha de A
      await authService.createAdditionalUser(
        {
          name: 'Outro Usuario',
          email: 'outro@cofre.local',
          password: 'OtherUserPassword#2026',
        },
        'operator',
      );

      const agentB = request.agent(app);
      const loginB = await agentB
        .post('/api/v1/auth/login')
        .send({
          email: 'outro@cofre.local',
          password: 'OtherUserPassword#2026',
        })
        .expect(200);
      const csrfB = loginB.body.data.csrfToken as string;

      await agentB.get(`/api/v1/vault/apps/${appId}`).expect(404);
      await agentB.get(`/api/v1/vault/apps/${appId}/credentials`).expect(404);
      await agentB
        .post(`/api/v1/vault/credentials/${credId}/reveal`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);
      await agentB
        .delete(`/api/v1/vault/apps/${appId}`)
        .set('X-CSRF-Token', csrfB)
        .expect(404);

      // Auditoria gravou reveal sem vazar segredos
      const auditRes = await agentA.get('/api/v1/db/audit-logs').expect(200);
      const rawAudit = JSON.stringify(auditRes.body.data);
      expect(rawAudit).toContain('vault_credential.reveal');
      expect(rawAudit).not.toContain('AwsSuperSecretPassword!99');
      expect(rawAudit).not.toContain('JBSWY3DPEHPK3PXP');
    } finally {
      db.close();
    }
  });
});
