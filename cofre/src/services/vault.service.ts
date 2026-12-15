import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.js';
import type {
  CreateVaultAppInput,
  CreateVaultCredentialInput,
  UpdateVaultAppInput,
  UpdateVaultCredentialInput,
} from '../dtos/vault.dto.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import type {
  RevealedCredentialSecrets,
  VaultAppWithCount,
  VaultCredentialRecord,
} from '../models/vault.model.js';
import { canAccessVaultApp, canAccessVaultCredential } from '../policies/vault.policy.js';
import type { DbSchemaRepository } from '../repositories/db-schema.repository.js';
import type { VaultRepository } from '../repositories/vault.repository.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { redactValue } from '../utils/logger.js';
import { generateTotpIfValidSecret } from '../utils/totp.js';

export class VaultService {
  constructor(
    private readonly vaultRepo: VaultRepository,
    private readonly auditRepo: DbSchemaRepository,
    private readonly config: AppConfig,
  ) {}

  private isGeneralAdmin(actor: AuthActor): boolean {
    const sharedOwner = this.config.SHARED_VAULT_OWNER_EMAIL?.trim().toLowerCase();
    if (!sharedOwner) return true;
    return actor.email.trim().toLowerCase() === sharedOwner;
  }

  listApps(actor: AuthActor): VaultAppWithCount[] {
    return this.vaultRepo.listAppsByOwner(actor.userId, 100, actor.email, this.isGeneralAdmin(actor));
  }

  getApp(actor: AuthActor, appId: string): VaultAppWithCount {
    const app = this.vaultRepo.findAppByIdAndOwner(appId, actor.userId, actor.email, this.isGeneralAdmin(actor));
    if (!canAccessVaultApp(actor, app)) {
      throw new AppError(404, 'VAULT_APP_NOT_FOUND', 'Aplicativo não encontrado.');
    }
    return app;
  }

  createApp(actor: AuthActor, input: CreateVaultAppInput): VaultAppWithCount {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.vaultRepo.createApp({
      id,
      ownerId: actor.userId,
      name: input.name.trim(),
      url: input.url.trim(),
      category: input.category,
      description: (input.description ?? '').trim(),
      isFavorite: Boolean(input.isFavorite),
      createdAt: now,
      updatedAt: now,
    });

    this.recordAudit(actor, 'vault_app.create', 'vault_app', id, input.name.trim(), {
      category: input.category,
    });

    return this.getApp(actor, id);
  }

  updateApp(actor: AuthActor, appId: string, input: UpdateVaultAppInput): VaultAppWithCount {
    const existing = this.getApp(actor, appId);
    const updatedAt = new Date().toISOString();

    this.vaultRepo.updateAppByOwner(existing.id, actor.userId, {
      name: input.name.trim(),
      url: input.url.trim(),
      category: input.category,
      description: (input.description ?? '').trim(),
      isFavorite: input.isFavorite,
      updatedAt,
    });

    this.recordAudit(actor, 'vault_app.update', 'vault_app', existing.id, input.name.trim(), {
      category: input.category,
      isFavorite: input.isFavorite,
    });

    return this.getApp(actor, existing.id);
  }

  deleteApp(actor: AuthActor, appId: string): void {
    const existing = this.getApp(actor, appId);
    this.vaultRepo.deleteAppByOwner(existing.id, actor.userId);
    this.recordAudit(actor, 'vault_app.delete', 'vault_app', existing.id, existing.name, {
      deletedCredentials: existing.credentialCount,
    });
  }

  listCredentials(actor: AuthActor, appId: string): VaultCredentialRecord[] {
    const app = this.getApp(actor, appId);
    const sharedOwner = this.config.SHARED_VAULT_OWNER_EMAIL;
    return this.vaultRepo
      .listCredentialsByAppAndOwner(app.id, actor.userId, 100)
      .filter((cred) => canAccessVaultCredential(actor, cred, sharedOwner));
  }

  createCredential(
    actor: AuthActor,
    appId: string,
    input: CreateVaultCredentialInput,
  ): VaultCredentialRecord {
    const app = this.getApp(actor, appId);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const key = this.config.VAULT_ENCRYPTION_KEY;

    const hasTwoFactor = Boolean(input.hasTwoFactor);
    const notesText = (input.notes ?? '').trim();
    const twoFactorSecretText = hasTwoFactor ? (input.twoFactorSecret ?? '').trim() : '';

    const record: VaultCredentialRecord = {
      id,
      appId: app.id,
      ownerId: actor.userId,
      label: (input.label ?? '').trim(),
      url: (input.url ?? '').trim(),
      login: input.login.trim(),
      encryptedPassword: encryptSecret(input.password, key),
      encryptedNotes: notesText ? encryptSecret(notesText, key) : '',
      hasTwoFactor,
      twoFactorType: hasTwoFactor ? input.twoFactorType ?? 'authenticator_app' : null,
      twoFactorLocation: hasTwoFactor ? (input.twoFactorLocation ?? '').trim() : '',
      encryptedTwoFactorSecret: twoFactorSecretText ? encryptSecret(twoFactorSecretText, key) : '',
      isExclusive: Boolean(input.isExclusive),
      createdByEmail: actor.email.trim().toLowerCase(),
      createdByName: actor.name.trim() || actor.email.trim().toLowerCase(),
      createdAt: now,
      updatedAt: now,
    };

    this.vaultRepo.createCredential(record);

    this.recordAudit(
      actor,
      'vault_credential.create',
      'vault_credential',
      record.id,
      `${app.name} / ${record.label || record.login}`,
      {
        appId: app.id,
        hasTwoFactor: record.hasTwoFactor,
        twoFactorType: record.twoFactorType,
      },
    );

    return record;
  }

  updateCredential(
    actor: AuthActor,
    credentialId: string,
    input: UpdateVaultCredentialInput,
  ): VaultCredentialRecord {
    const existing = this.vaultRepo.findCredentialByIdAndOwner(credentialId, actor.userId);
    if (!canAccessVaultCredential(actor, existing, this.config.SHARED_VAULT_OWNER_EMAIL)) {
      throw new AppError(404, 'VAULT_CREDENTIAL_NOT_FOUND', 'Credencial não encontrada.');
    }

    const app = this.getApp(actor, existing.appId);
    const key = this.config.VAULT_ENCRYPTION_KEY;
    const updatedAt = new Date().toISOString();

    const encryptedPassword = input.password
      ? encryptSecret(input.password, key)
      : existing.encryptedPassword;

    const encryptedNotes =
      input.notes !== undefined
        ? input.notes.trim()
          ? encryptSecret(input.notes.trim(), key)
          : ''
        : existing.encryptedNotes;

    const hasTwoFactor = Boolean(input.hasTwoFactor);
    let encryptedTwoFactorSecret = '';
    if (hasTwoFactor) {
      if (input.twoFactorSecret !== undefined) {
        encryptedTwoFactorSecret = input.twoFactorSecret.trim()
          ? encryptSecret(input.twoFactorSecret.trim(), key)
          : '';
      } else {
        encryptedTwoFactorSecret = existing.encryptedTwoFactorSecret;
      }
    }

    const isExclusive = input.isExclusive !== undefined ? Boolean(input.isExclusive) : existing.isExclusive;
    const createdByEmail = existing.createdByEmail || actor.email.trim().toLowerCase();
    const createdByName = existing.createdByName || actor.name.trim() || actor.email.trim().toLowerCase();

    this.vaultRepo.updateCredentialByOwner(existing.id, actor.userId, {
      label: (input.label ?? '').trim(),
      url: (input.url ?? '').trim(),
      login: input.login.trim(),
      encryptedPassword,
      encryptedNotes,
      hasTwoFactor,
      twoFactorType: hasTwoFactor ? input.twoFactorType ?? 'authenticator_app' : null,
      twoFactorLocation: hasTwoFactor ? (input.twoFactorLocation ?? '').trim() : '',
      encryptedTwoFactorSecret,
      isExclusive,
      createdByEmail,
      createdByName,
      updatedAt,
    });

    const updated = this.vaultRepo.findCredentialByIdAndOwner(existing.id, actor.userId);
    if (!updated) {
      throw new AppError(404, 'VAULT_CREDENTIAL_NOT_FOUND', 'Credencial não encontrada.');
    }

    this.recordAudit(
      actor,
      'vault_credential.update',
      'vault_credential',
      updated.id,
      `${app.name} / ${updated.label || updated.login}`,
      {
        appId: app.id,
        passwordChanged: Boolean(input.password),
        hasTwoFactor: updated.hasTwoFactor,
      },
    );

    return updated;
  }

  deleteCredential(actor: AuthActor, credentialId: string): void {
    const existing = this.vaultRepo.findCredentialByIdAndOwner(credentialId, actor.userId);
    if (!canAccessVaultCredential(actor, existing, this.config.SHARED_VAULT_OWNER_EMAIL)) {
      throw new AppError(404, 'VAULT_CREDENTIAL_NOT_FOUND', 'Credencial não encontrada.');
    }

    const app = this.vaultRepo.findAppByIdAndOwner(existing.appId, actor.userId);
    this.vaultRepo.deleteCredentialByOwner(existing.id, actor.userId);

    this.recordAudit(
      actor,
      'vault_credential.delete',
      'vault_credential',
      existing.id,
      `${app?.name ?? 'App'} / ${existing.label || existing.login}`,
      {
        appId: existing.appId,
      },
    );
  }

  revealCredential(actor: AuthActor, credentialId: string): RevealedCredentialSecrets {
    const existing = this.vaultRepo.findCredentialByIdAndOwner(credentialId, actor.userId);
    if (!canAccessVaultCredential(actor, existing, this.config.SHARED_VAULT_OWNER_EMAIL)) {
      throw new AppError(404, 'VAULT_CREDENTIAL_NOT_FOUND', 'Credencial não encontrada.');
    }

    const app = this.vaultRepo.findAppByIdAndOwner(existing.appId, actor.userId);
    const key = this.config.VAULT_ENCRYPTION_KEY;

    const password = decryptSecret(existing.encryptedPassword, key);
    const notes = existing.encryptedNotes ? decryptSecret(existing.encryptedNotes, key) : '';
    const twoFactorSecret =
      existing.hasTwoFactor && existing.encryptedTwoFactorSecret
        ? decryptSecret(existing.encryptedTwoFactorSecret, key)
        : '';

    const totp = twoFactorSecret ? generateTotpIfValidSecret(twoFactorSecret) : null;

    this.recordAudit(
      actor,
      'vault_credential.reveal',
      'vault_credential',
      existing.id,
      `${app?.name ?? 'App'} / ${existing.label || existing.login}`,
      {
        appId: existing.appId,
        totpGenerated: Boolean(totp),
      },
    );

    return {
      credentialId: existing.id,
      password,
      notes,
      twoFactorSecret,
      totpCode: totp?.code ?? null,
      totpRemainingSeconds: totp?.remainingSeconds ?? null,
    };
  }

  private recordAudit(
    actor: AuthActor,
    action: string,
    resourceType: string,
    resourceId: string | null,
    targetLabel: string,
    metadata: Record<string, unknown>,
  ): void {
    this.auditRepo.insertAuditLog({
      id: crypto.randomUUID(),
      actorId: actor.userId,
      actorEmail: actor.email,
      action,
      resourceType,
      resourceId,
      targetLabel,
      metadataJson: JSON.stringify(redactValue(metadata)),
      status: 'success',
      createdAt: new Date().toISOString(),
    });
  }
}
