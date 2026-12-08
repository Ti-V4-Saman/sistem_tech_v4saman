import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditLogRecord,
  ConnectionHealthStatus,
  ConnectionSslMode,
  DbSchemaRecord,
  SchemaEnvironment,
} from '../models/db-schema.model.js';
import type { DatabaseEngine } from '../utils/sql-safety.js';

interface DbSchemaRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  environment: string;
  engine: string;
  host: string;
  port: number;
  root_username: string;
  encrypted_password: string;
  ssl_mode: string;
  default_database: string;
  last_tested_at: string | null;
  last_status: string;
  last_version: string | null;
  created_at: string;
  updated_at: string;
}

interface AuditLogRow {
  id: string;
  actor_id: string;
  actor_email: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  target_label: string;
  metadata_json: string;
  status: string;
  created_at: string;
}

function mapSchema(row: DbSchemaRow): DbSchemaRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description,
    environment: row.environment as SchemaEnvironment,
    engine: row.engine as DatabaseEngine,
    host: row.host,
    port: Number(row.port),
    rootUsername: row.root_username,
    encryptedPassword: row.encrypted_password,
    sslMode: row.ssl_mode as ConnectionSslMode,
    defaultDatabase: row.default_database,
    lastTestedAt: row.last_tested_at,
    lastStatus: row.last_status as ConnectionHealthStatus,
    lastVersion: row.last_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAudit(row: AuditLogRow): AuditLogRecord {
  return {
    id: row.id,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    targetLabel: row.target_label,
    metadataJson: row.metadata_json,
    status: row.status as 'success' | 'failure',
    createdAt: row.created_at,
  };
}

export class DbSchemaRepository {
  constructor(private readonly db: DatabaseSync) {}

  listByOwner(ownerId: string, limit = 100): DbSchemaRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT * FROM db_schemas
         WHERE owner_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(ownerId, safeLimit) as unknown as DbSchemaRow[];
    return rows.map(mapSchema);
  }

  findByIdAndOwner(id: string, ownerId: string): DbSchemaRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM db_schemas
         WHERE id = ? AND owner_id = ?
         LIMIT 1`,
      )
      .get(id, ownerId) as DbSchemaRow | undefined;
    return row ? mapSchema(row) : null;
  }

  create(record: DbSchemaRecord): void {
    this.db
      .prepare(
        `INSERT INTO db_schemas (
          id, owner_id, name, description, environment, engine, host, port,
          root_username, encrypted_password, ssl_mode, default_database,
          last_tested_at, last_status, last_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.ownerId,
        record.name,
        record.description,
        record.environment,
        record.engine,
        record.host,
        record.port,
        record.rootUsername,
        record.encryptedPassword,
        record.sslMode,
        record.defaultDatabase,
        record.lastTestedAt,
        record.lastStatus,
        record.lastVersion,
        record.createdAt,
        record.updatedAt,
      );
  }

  updateByOwner(
    id: string,
    ownerId: string,
    fields: {
      name: string;
      description: string;
      environment: SchemaEnvironment;
      host: string;
      port: number;
      rootUsername: string;
      encryptedPassword: string;
      sslMode: ConnectionSslMode;
      defaultDatabase: string;
      updatedAt: string;
    },
  ): boolean {
    const res = this.db
      .prepare(
        `UPDATE db_schemas
         SET name = ?, description = ?, environment = ?, host = ?, port = ?,
             root_username = ?, encrypted_password = ?, ssl_mode = ?,
             default_database = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(
        fields.name,
        fields.description,
        fields.environment,
        fields.host,
        fields.port,
        fields.rootUsername,
        fields.encryptedPassword,
        fields.sslMode,
        fields.defaultDatabase,
        fields.updatedAt,
        id,
        ownerId,
      );
    return Number(res.changes) > 0;
  }

  updateHealth(
    id: string,
    ownerId: string,
    status: ConnectionHealthStatus,
    version: string | null,
    testedAt: string,
  ): void {
    this.db
      .prepare(
        `UPDATE db_schemas
         SET last_status = ?, last_version = ?, last_tested_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(status, version, testedAt, testedAt, id, ownerId);
  }

  deleteByOwner(id: string, ownerId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM db_schemas WHERE id = ? AND owner_id = ?')
      .run(id, ownerId);
    return Number(res.changes) > 0;
  }

  insertAuditLog(entry: AuditLogRecord): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, actor_id, actor_email, action, resource_type, resource_id,
          target_label, metadata_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.actorId,
        entry.actorEmail,
        entry.action,
        entry.resourceType,
        entry.resourceId,
        entry.targetLabel,
        entry.metadataJson,
        entry.status,
        entry.createdAt,
      );
  }

  listAuditLogsByActor(actorId: string, limit = 50): AuditLogRecord[] {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE actor_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(actorId, safeLimit) as unknown as AuditLogRow[];
    return rows.map(mapAudit);
  }
}
