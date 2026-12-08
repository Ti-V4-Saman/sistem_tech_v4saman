import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.js';
import {
  buildMaskedKeyPreview,
  type CreateApiKeyInput,
  type UpdateApiKeyInput,
} from '../dtos/api-key.dto.js';
import type { RevealedApiKeySecrets, VaultApiKeyRecord } from '../models/api-key.model.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import { canAccessApiKey } from '../policies/api-key.policy.js';
import type { ApiKeyRepository } from '../repositories/api-key.repository.js';
import type { DbSchemaRepository } from '../repositories/db-schema.repository.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { redactValue } from '../utils/logger.js';

export class ApiKeyService {
  constructor(
    private readonly apiKeyRepo: ApiKeyRepository,
    private readonly auditRepo: DbSchemaRepository,
    private readonly config: AppConfig,
  ) {}

  listApiKeys(actor: AuthActor): VaultApiKeyRecord[] {
    return this.apiKeyRepo.listByOwner(actor.userId, 100);
  }

  getApiKey(actor: AuthActor, id: string): VaultApiKeyRecord {
    const found = this.apiKeyRepo.findByIdAndOwner(id, actor.userId);
    if (!canAccessApiKey(actor, found)) {
      throw new AppError(404, 'API_KEY_NOT_FOUND', 'Chave de API não encontrada.');
    }
    return found;
  }

  createApiKey(actor: AuthActor, input: CreateApiKeyInput): VaultApiKeyRecord {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const key = this.config.VAULT_ENCRYPTION_KEY;
    const notesTrimmed = (input.notes ?? '').trim();

    const record: VaultApiKeyRecord = {
      id,
      ownerId: actor.userId,
      name: input.name.trim(),
      provider: input.provider.trim(),
      environment: input.environment,
      status: input.status,
      envVarName: (input.envVarName ?? '').trim(),
      consoleUrl: (input.consoleUrl ?? '').trim(),
      orgOrProjectId: (input.orgOrProjectId ?? '').trim(),
      keyPreview: buildMaskedKeyPreview(input.apiKey),
      encryptedApiKey: encryptSecret(input.apiKey.trim(), key),
      encryptedNotes: notesTrimmed ? encryptSecret(notesTrimmed, key) : '',
      expiresAt: input.expiresAt && input.expiresAt.trim() ? input.expiresAt.trim() : null,
      isFavorite: Boolean(input.isFavorite),
      createdAt: now,
      updatedAt: now,
    };

    this.apiKeyRepo.create(record);
    this.recordAudit(actor, 'api_key.create', record.id, `${record.provider} / ${record.name}`, {
      provider: record.provider,
      environment: record.environment,
      status: record.status,
    });

    return record;
  }

  updateApiKey(actor: AuthActor, id: string, input: UpdateApiKeyInput): VaultApiKeyRecord {
    const existing = this.getApiKey(actor, id);
    const key = this.config.VAULT_ENCRYPTION_KEY;
    const updatedAt = new Date().toISOString();

    const encryptedApiKey = input.apiKey
      ? encryptSecret(input.apiKey.trim(), key)
      : existing.encryptedApiKey;

    const keyPreview = input.apiKey ? buildMaskedKeyPreview(input.apiKey) : existing.keyPreview;

    const encryptedNotes =
      input.notes !== undefined
        ? input.notes.trim()
          ? encryptSecret(input.notes.trim(), key)
          : ''
        : existing.encryptedNotes;

    this.apiKeyRepo.updateByOwner(existing.id, actor.userId, {
      name: input.name.trim(),
      provider: input.provider.trim(),
      environment: input.environment,
      status: input.status,
      envVarName: (input.envVarName ?? '').trim(),
      consoleUrl: (input.consoleUrl ?? '').trim(),
      orgOrProjectId: (input.orgOrProjectId ?? '').trim(),
      keyPreview,
      encryptedApiKey,
      encryptedNotes,
      expiresAt: input.expiresAt && input.expiresAt.trim() ? input.expiresAt.trim() : null,
      isFavorite: input.isFavorite,
      updatedAt,
    });

    const updated = this.getApiKey(actor, existing.id);
    this.recordAudit(actor, 'api_key.update', updated.id, `${updated.provider} / ${updated.name}`, {
      provider: updated.provider,
      status: updated.status,
      keyRotated: Boolean(input.apiKey),
    });

    return updated;
  }

  deleteApiKey(actor: AuthActor, id: string): void {
    const existing = this.getApiKey(actor, id);
    this.apiKeyRepo.deleteByOwner(existing.id, actor.userId);
    this.recordAudit(actor, 'api_key.delete', existing.id, `${existing.provider} / ${existing.name}`, {
      provider: existing.provider,
    });
  }

  revealApiKey(actor: AuthActor, id: string): RevealedApiKeySecrets {
    const existing = this.getApiKey(actor, id);
    const key = this.config.VAULT_ENCRYPTION_KEY;

    const apiKey = decryptSecret(existing.encryptedApiKey, key);
    const notes = existing.encryptedNotes ? decryptSecret(existing.encryptedNotes, key) : '';

    this.recordAudit(actor, 'api_key.reveal', existing.id, `${existing.provider} / ${existing.name}`, {
      provider: existing.provider,
      environment: existing.environment,
    });

    return {
      apiKeyId: existing.id,
      apiKey,
      notes,
    };
  }

  private recordAudit(
    actor: AuthActor,
    action: string,
    resourceId: string,
    targetLabel: string,
    metadata: Record<string, unknown>,
  ): void {
    this.auditRepo.insertAuditLog({
      id: crypto.randomUUID(),
      actorId: actor.userId,
      actorEmail: actor.email,
      action,
      resourceType: 'api_key',
      resourceId,
      targetLabel,
      metadataJson: JSON.stringify(redactValue(metadata)),
      status: 'success',
      createdAt: new Date().toISOString(),
    });
  }
}
