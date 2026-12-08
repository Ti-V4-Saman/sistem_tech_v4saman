import type { DatabaseSync } from 'node:sqlite';
import type {
  ApiKeyEnvironment,
  ApiKeyStatus,
  VaultApiKeyRecord,
} from '../models/api-key.model.js';

interface ApiKeyRow {
  id: string;
  owner_id: string;
  name: string;
  provider: string;
  environment: string;
  status: string;
  env_var_name: string;
  console_url: string;
  org_or_project_id: string;
  key_preview: string;
  encrypted_api_key: string;
  encrypted_notes: string;
  expires_at: string | null;
  is_favorite: number;
  created_at: string;
  updated_at: string;
}

function mapApiKey(row: ApiKeyRow): VaultApiKeyRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    provider: row.provider,
    environment: row.environment as ApiKeyEnvironment,
    status: row.status as ApiKeyStatus,
    envVarName: row.env_var_name,
    consoleUrl: row.console_url,
    orgOrProjectId: row.org_or_project_id,
    keyPreview: row.key_preview,
    encryptedApiKey: row.encrypted_api_key,
    encryptedNotes: row.encrypted_notes,
    expiresAt: row.expires_at,
    isFavorite: row.is_favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ApiKeyRepository {
  constructor(private readonly db: DatabaseSync) {}

  listByOwner(ownerId: string, limit = 100): VaultApiKeyRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT * FROM vault_api_keys
         WHERE owner_id = ?
         ORDER BY is_favorite DESC, lower(provider) ASC, lower(name) ASC
         LIMIT ?`,
      )
      .all(ownerId, safeLimit) as unknown as ApiKeyRow[];
    return rows.map(mapApiKey);
  }

  findByIdAndOwner(id: string, ownerId: string): VaultApiKeyRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM vault_api_keys
         WHERE id = ? AND owner_id = ?
         LIMIT 1`,
      )
      .get(id, ownerId) as ApiKeyRow | undefined;
    return row ? mapApiKey(row) : null;
  }

  create(record: VaultApiKeyRecord): void {
    this.db
      .prepare(
        `INSERT INTO vault_api_keys (
          id, owner_id, name, provider, environment, status, env_var_name, console_url,
          org_or_project_id, key_preview, encrypted_api_key, encrypted_notes,
          expires_at, is_favorite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.ownerId,
        record.name,
        record.provider,
        record.environment,
        record.status,
        record.envVarName,
        record.consoleUrl,
        record.orgOrProjectId,
        record.keyPreview,
        record.encryptedApiKey,
        record.encryptedNotes,
        record.expiresAt,
        record.isFavorite ? 1 : 0,
        record.createdAt,
        record.updatedAt,
      );
  }

  updateByOwner(
    id: string,
    ownerId: string,
    fields: {
      name: string;
      provider: string;
      environment: ApiKeyEnvironment;
      status: ApiKeyStatus;
      envVarName: string;
      consoleUrl: string;
      orgOrProjectId: string;
      keyPreview: string;
      encryptedApiKey: string;
      encryptedNotes: string;
      expiresAt: string | null;
      isFavorite: boolean;
      updatedAt: string;
    },
  ): boolean {
    const res = this.db
      .prepare(
        `UPDATE vault_api_keys
         SET name = ?, provider = ?, environment = ?, status = ?, env_var_name = ?,
             console_url = ?, org_or_project_id = ?, key_preview = ?,
             encrypted_api_key = ?, encrypted_notes = ?, expires_at = ?,
             is_favorite = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(
        fields.name,
        fields.provider,
        fields.environment,
        fields.status,
        fields.envVarName,
        fields.consoleUrl,
        fields.orgOrProjectId,
        fields.keyPreview,
        fields.encryptedApiKey,
        fields.encryptedNotes,
        fields.expiresAt,
        fields.isFavorite ? 1 : 0,
        fields.updatedAt,
        id,
        ownerId,
      );
    return Number(res.changes) > 0;
  }

  deleteByOwner(id: string, ownerId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM vault_api_keys WHERE id = ? AND owner_id = ?')
      .run(id, ownerId);
    return Number(res.changes) > 0;
  }
}
