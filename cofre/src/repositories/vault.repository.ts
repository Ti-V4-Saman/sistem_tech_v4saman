import type { DatabaseSync } from 'node:sqlite';
import type {
  TwoFactorType,
  VaultAppRecord,
  VaultAppWithCount,
  VaultCategory,
  VaultCredentialRecord,
} from '../models/vault.model.js';

interface VaultAppRow {
  id: string;
  owner_id: string;
  name: string;
  url: string;
  category: string;
  description: string;
  is_favorite: number;
  created_at: string;
  updated_at: string;
  credential_count?: number;
  two_factor_count?: number;
}

interface VaultCredentialRow {
  id: string;
  app_id: string;
  owner_id: string;
  label: string;
  url: string;
  login: string;
  encrypted_password: string;
  encrypted_notes: string;
  has_two_factor: number;
  two_factor_type: string | null;
  two_factor_location: string;
  encrypted_two_factor_secret: string;
  is_exclusive: number;
  created_by_email: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

function mapApp(row: VaultAppRow): VaultAppRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    url: row.url,
    category: row.category as VaultCategory,
    description: row.description,
    isFavorite: row.is_favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAppWithCount(row: VaultAppRow): VaultAppWithCount {
  return {
    ...mapApp(row),
    credentialCount: Number(row.credential_count ?? 0),
    twoFactorCount: Number(row.two_factor_count ?? 0),
  };
}

function mapCredential(row: VaultCredentialRow): VaultCredentialRecord {
  return {
    id: row.id,
    appId: row.app_id,
    ownerId: row.owner_id,
    label: row.label,
    url: row.url,
    login: row.login,
    encryptedPassword: row.encrypted_password,
    encryptedNotes: row.encrypted_notes,
    hasTwoFactor: row.has_two_factor === 1,
    twoFactorType: (row.two_factor_type as TwoFactorType | null) ?? null,
    twoFactorLocation: row.two_factor_location,
    encryptedTwoFactorSecret: row.encrypted_two_factor_secret,
    isExclusive: row.is_exclusive === 1,
    createdByEmail: row.created_by_email ?? '',
    createdByName: row.created_by_name ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class VaultRepository {
  constructor(private readonly db: DatabaseSync) {}

  listAppsByOwner(
    ownerId: string,
    limit = 100,
    viewerEmail?: string,
    isGeneralAdmin = true,
  ): VaultAppWithCount[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    if (isGeneralAdmin || !viewerEmail) {
      const rows = this.db
        .prepare(
          `SELECT a.*,
                  COUNT(c.id) AS credential_count,
                  COALESCE(SUM(CASE WHEN c.has_two_factor = 1 THEN 1 ELSE 0 END), 0) AS two_factor_count
           FROM vault_apps a
           LEFT JOIN vault_credentials c ON c.app_id = a.id AND c.owner_id = a.owner_id
           WHERE a.owner_id = ?
           GROUP BY a.id
           ORDER BY a.is_favorite DESC, lower(a.name) ASC
           LIMIT ?`,
        )
        .all(ownerId, safeLimit) as unknown as VaultAppRow[];
      return rows.map(mapAppWithCount);
    }

    const rows = this.db
      .prepare(
        `SELECT a.*,
                COUNT(c.id) AS credential_count,
                COALESCE(SUM(CASE WHEN c.has_two_factor = 1 THEN 1 ELSE 0 END), 0) AS two_factor_count
         FROM vault_apps a
         LEFT JOIN vault_credentials c
           ON c.app_id = a.id
          AND c.owner_id = a.owner_id
          AND (c.is_exclusive = 0 OR lower(c.created_by_email) = lower(?))
         WHERE a.owner_id = ?
         GROUP BY a.id
         ORDER BY a.is_favorite DESC, lower(a.name) ASC
         LIMIT ?`,
      )
      .all(viewerEmail, ownerId, safeLimit) as unknown as VaultAppRow[];
    return rows.map(mapAppWithCount);
  }

  findAppByIdAndOwner(
    appId: string,
    ownerId: string,
    viewerEmail?: string,
    isGeneralAdmin = true,
  ): VaultAppWithCount | null {
    if (isGeneralAdmin || !viewerEmail) {
      const row = this.db
        .prepare(
          `SELECT a.*,
                  COUNT(c.id) AS credential_count,
                  COALESCE(SUM(CASE WHEN c.has_two_factor = 1 THEN 1 ELSE 0 END), 0) AS two_factor_count
           FROM vault_apps a
           LEFT JOIN vault_credentials c ON c.app_id = a.id AND c.owner_id = a.owner_id
           WHERE a.id = ? AND a.owner_id = ?
           GROUP BY a.id
           LIMIT 1`,
        )
        .get(appId, ownerId) as VaultAppRow | undefined;
      return row ? mapAppWithCount(row) : null;
    }

    const row = this.db
      .prepare(
        `SELECT a.*,
                COUNT(c.id) AS credential_count,
                COALESCE(SUM(CASE WHEN c.has_two_factor = 1 THEN 1 ELSE 0 END), 0) AS two_factor_count
         FROM vault_apps a
         LEFT JOIN vault_credentials c
           ON c.app_id = a.id
          AND c.owner_id = a.owner_id
          AND (c.is_exclusive = 0 OR lower(c.created_by_email) = lower(?))
         WHERE a.id = ? AND a.owner_id = ?
         GROUP BY a.id
         LIMIT 1`,
      )
      .get(viewerEmail, appId, ownerId) as VaultAppRow | undefined;
    return row ? mapAppWithCount(row) : null;
  }

  createApp(record: VaultAppRecord): void {
    this.db
      .prepare(
        `INSERT INTO vault_apps (
          id, owner_id, name, url, category, description, is_favorite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.ownerId,
        record.name,
        record.url,
        record.category,
        record.description,
        record.isFavorite ? 1 : 0,
        record.createdAt,
        record.updatedAt,
      );
  }

  updateAppByOwner(
    appId: string,
    ownerId: string,
    fields: {
      name: string;
      url: string;
      category: VaultCategory;
      description: string;
      isFavorite: boolean;
      updatedAt: string;
    },
  ): boolean {
    const res = this.db
      .prepare(
        `UPDATE vault_apps
         SET name = ?, url = ?, category = ?, description = ?, is_favorite = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(
        fields.name,
        fields.url,
        fields.category,
        fields.description,
        fields.isFavorite ? 1 : 0,
        fields.updatedAt,
        appId,
        ownerId,
      );
    return Number(res.changes) > 0;
  }

  deleteAppByOwner(appId: string, ownerId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM vault_apps WHERE id = ? AND owner_id = ?')
      .run(appId, ownerId);
    return Number(res.changes) > 0;
  }

  listCredentialsByAppAndOwner(appId: string, ownerId: string, limit = 100): VaultCredentialRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT * FROM vault_credentials
         WHERE app_id = ? AND owner_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(appId, ownerId, safeLimit) as unknown as VaultCredentialRow[];
    return rows.map(mapCredential);
  }

  listAllCredentialsByOwner(ownerId: string, limit = 100): VaultCredentialRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT * FROM vault_credentials
         WHERE owner_id = ?
         ORDER BY updated_at DESC
         LIMIT ?`,
      )
      .all(ownerId, safeLimit) as unknown as VaultCredentialRow[];
    return rows.map(mapCredential);
  }

  findCredentialByIdAndOwner(credentialId: string, ownerId: string): VaultCredentialRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM vault_credentials
         WHERE id = ? AND owner_id = ?
         LIMIT 1`,
      )
      .get(credentialId, ownerId) as VaultCredentialRow | undefined;
    return row ? mapCredential(row) : null;
  }

  createCredential(record: VaultCredentialRecord): void {
    this.db
      .prepare(
        `INSERT INTO vault_credentials (
          id, app_id, owner_id, label, url, login, encrypted_password, encrypted_notes,
          has_two_factor, two_factor_type, two_factor_location, encrypted_two_factor_secret,
          is_exclusive, created_by_email, created_by_name,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.appId,
        record.ownerId,
        record.label,
        record.url,
        record.login,
        record.encryptedPassword,
        record.encryptedNotes,
        record.hasTwoFactor ? 1 : 0,
        record.twoFactorType,
        record.twoFactorLocation,
        record.encryptedTwoFactorSecret,
        record.isExclusive ? 1 : 0,
        record.createdByEmail,
        record.createdByName,
        record.createdAt,
        record.updatedAt,
      );
  }

  updateCredentialByOwner(
    credentialId: string,
    ownerId: string,
    fields: {
      label: string;
      url: string;
      login: string;
      encryptedPassword: string;
      encryptedNotes: string;
      hasTwoFactor: boolean;
      twoFactorType: TwoFactorType | null;
      twoFactorLocation: string;
      encryptedTwoFactorSecret: string;
      isExclusive: boolean;
      createdByEmail: string;
      createdByName: string;
      updatedAt: string;
    },
  ): boolean {
    const res = this.db
      .prepare(
        `UPDATE vault_credentials
         SET label = ?, url = ?, login = ?, encrypted_password = ?, encrypted_notes = ?,
             has_two_factor = ?, two_factor_type = ?, two_factor_location = ?,
             encrypted_two_factor_secret = ?, is_exclusive = ?, created_by_email = ?,
             created_by_name = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(
        fields.label,
        fields.url,
        fields.login,
        fields.encryptedPassword,
        fields.encryptedNotes,
        fields.hasTwoFactor ? 1 : 0,
        fields.twoFactorType,
        fields.twoFactorLocation,
        fields.encryptedTwoFactorSecret,
        fields.isExclusive ? 1 : 0,
        fields.createdByEmail,
        fields.createdByName,
        fields.updatedAt,
        credentialId,
        ownerId,
      );
    return Number(res.changes) > 0;
  }

  deleteCredentialByOwner(credentialId: string, ownerId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM vault_credentials WHERE id = ? AND owner_id = ?')
      .run(credentialId, ownerId);
    return Number(res.changes) > 0;
  }
}
