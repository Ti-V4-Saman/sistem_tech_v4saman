import crypto from 'node:crypto';
import net from 'node:net';
import type { AppConfig } from '../config/env.js';
import type {
  CreateDbUserInput,
  CreateSchemaInput,
  UpdateDbUserInput,
  UpdateDbUserPrivilegesInput,
  UpdateSchemaInput,
} from '../dtos/db-schema.dto.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import type {
  AuditLogRecord,
  ConnectionTestResult,
  DbSchemaRecord,
  DecryptedSchemaConnection,
  RemoteDatabaseInfo,
  RemoteDatabaseUser,
  ServerUserSummary,
} from '../models/db-schema.model.js';
import { canAccessSchema, canManageSchema } from '../policies/schema.policy.js';
import type { DbSchemaRepository } from '../repositories/db-schema.repository.js';
import {
  type AdapterFactory,
  createDatabaseEngineAdapter,
} from '../repositories/drivers/database-adapter.interface.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { redactValue } from '../utils/logger.js';
import { assertValidIdentifier, assertValidMysqlHost } from '../utils/sql-safety.js';

function isPrivateOrLoopbackHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (net.isIPv6(lower)) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

export class DbSchemaService {
  constructor(
    private readonly schemaRepo: DbSchemaRepository,
    private readonly config: AppConfig,
    private readonly adapterFactory: AdapterFactory = createDatabaseEngineAdapter,
  ) {}

  listSchemas(actor: AuthActor): DbSchemaRecord[] {
    return this.schemaRepo.listByOwner(actor.userId, 100);
  }

  getSchema(actor: AuthActor, schemaId: string): DbSchemaRecord {
    const schema = this.schemaRepo.findByIdAndOwner(schemaId, actor.userId);
    if (!canAccessSchema(actor, schema)) {
      throw new AppError(404, 'SCHEMA_NOT_FOUND', 'Schema não encontrado.');
    }
    return schema;
  }

  createSchema(actor: AuthActor, input: CreateSchemaInput): DbSchemaRecord {
    this.assertHostAllowed(input.host);

    const now = new Date().toISOString();
    const record: DbSchemaRecord = {
      id: crypto.randomUUID(),
      ownerId: actor.userId,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      environment: input.environment,
      engine: input.engine,
      host: input.host.trim(),
      port: input.port,
      rootUsername: input.rootUsername.trim(),
      encryptedPassword: encryptSecret(input.rootPassword, this.config.VAULT_ENCRYPTION_KEY),
      sslMode: input.sslMode,
      defaultDatabase: (input.defaultDatabase ?? '').trim(),
      lastTestedAt: null,
      lastStatus: 'unknown',
      lastVersion: null,
      createdAt: now,
      updatedAt: now,
    };

    this.schemaRepo.create(record);
    this.recordAudit(actor, 'schema.create', 'schema', record.id, record.name, {
      engine: record.engine,
      host: record.host,
      port: record.port,
      environment: record.environment,
    });

    return record;
  }

  updateSchema(actor: AuthActor, schemaId: string, input: UpdateSchemaInput): DbSchemaRecord {
    const existing = this.schemaRepo.findByIdAndOwner(schemaId, actor.userId);
    if (!canManageSchema(actor, existing)) {
      throw new AppError(404, 'SCHEMA_NOT_FOUND', 'Schema não encontrado.');
    }

    this.assertHostAllowed(input.host);

    const updatedAt = new Date().toISOString();
    const encryptedPassword = input.rootPassword
      ? encryptSecret(input.rootPassword, this.config.VAULT_ENCRYPTION_KEY)
      : existing.encryptedPassword;

    this.schemaRepo.updateByOwner(schemaId, actor.userId, {
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      environment: input.environment,
      host: input.host.trim(),
      port: input.port,
      rootUsername: input.rootUsername.trim(),
      encryptedPassword,
      sslMode: input.sslMode,
      defaultDatabase: (input.defaultDatabase ?? '').trim(),
      updatedAt,
    });

    const updated = this.getSchema(actor, schemaId);
    this.recordAudit(actor, 'schema.update', 'schema', updated.id, updated.name, {
      host: updated.host,
      port: updated.port,
      passwordRotated: Boolean(input.rootPassword),
    });

    return updated;
  }

  deleteSchema(actor: AuthActor, schemaId: string): void {
    const existing = this.schemaRepo.findByIdAndOwner(schemaId, actor.userId);
    if (!canManageSchema(actor, existing)) {
      throw new AppError(404, 'SCHEMA_NOT_FOUND', 'Schema não encontrado.');
    }
    this.schemaRepo.deleteByOwner(schemaId, actor.userId);
    this.recordAudit(actor, 'schema.delete', 'schema', existing.id, existing.name, {
      engine: existing.engine,
      host: existing.host,
    });
  }

  async testSchemaConnection(actor: AuthActor, schemaId: string): Promise<ConnectionTestResult> {
    const schema = this.getSchema(actor, schemaId);
    const adapter = this.adapterFactory(this.decryptConnection(schema));
    const testedAt = new Date().toISOString();

    try {
      const result = await adapter.testConnection();
      this.schemaRepo.updateHealth(schema.id, actor.userId, 'online', result.serverVersion, testedAt);
      this.recordAudit(actor, 'schema.test_connection', 'schema', schema.id, schema.name, {
        serverVersion: result.serverVersion,
        latencyMs: result.latencyMs,
      });
      return result;
    } catch (err) {
      this.schemaRepo.updateHealth(schema.id, actor.userId, 'error', schema.lastVersion, testedAt);
      this.recordAudit(
        actor,
        'schema.test_connection',
        'schema',
        schema.id,
        schema.name,
        { errorCode: err instanceof AppError ? err.errorCode : 'UNKNOWN' },
        'failure',
      );
      throw err;
    }
  }

  async listDatabases(actor: AuthActor, schemaId: string): Promise<RemoteDatabaseInfo[]> {
    const schema = this.getSchema(actor, schemaId);
    const adapter = this.adapterFactory(this.decryptConnection(schema));
    return adapter.listDatabases();
  }

  async listServerUsers(actor: AuthActor, schemaId: string): Promise<ServerUserSummary[]> {
    const schema = this.getSchema(actor, schemaId);
    const adapter = this.adapterFactory(this.decryptConnection(schema));
    return adapter.listServerUsers();
  }

  async listDatabaseUsers(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
  ): Promise<RemoteDatabaseUser[]> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const schema = this.getSchema(actor, schemaId);
    const adapter = this.adapterFactory(this.decryptConnection(schema));
    return adapter.listUsers(safeDb);
  }

  async createDatabaseUser(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
    input: CreateDbUserInput,
  ): Promise<void> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const schema = this.getSchema(actor, schemaId);
    const safeHost = schema.engine === 'mysql' ? assertValidMysqlHost(input.host || '%') : 'any';
    const adapter = this.adapterFactory(this.decryptConnection(schema));

    await adapter.createUser({
      databaseName: safeDb,
      username: safeUser,
      host: safeHost,
      password: input.password,
      preset: input.preset,
      privileges: input.privileges ?? [],
      connectionLimit: input.connectionLimit,
      validUntil: input.validUntil,
    });

    this.recordAudit(actor, 'db_user.create', 'db_user', schema.id, `${schema.name}/${safeDb}/${safeUser}`, {
      database: safeDb,
      username: safeUser,
      host: safeHost,
      preset: input.preset,
    });
  }

  async updateDatabaseUser(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
    username: string,
    input: UpdateDbUserInput,
  ): Promise<void> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const schema = this.getSchema(actor, schemaId);
    const safeHost = schema.engine === 'mysql' ? assertValidMysqlHost(input.host || '%') : 'any';
    const adapter = this.adapterFactory(this.decryptConnection(schema));

    await adapter.updateUser({
      databaseName: safeDb,
      username: safeUser,
      host: safeHost,
      newPassword: input.newPassword,
      connectionLimit: input.connectionLimit,
      validUntil: input.validUntil,
    });

    this.recordAudit(actor, 'db_user.update', 'db_user', schema.id, `${schema.name}/${safeDb}/${safeUser}`, {
      database: safeDb,
      username: safeUser,
      host: safeHost,
      passwordChanged: Boolean(input.newPassword),
      connectionLimitUpdated: input.connectionLimit !== undefined,
    });
  }

  async setDatabaseUserStatus(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
    username: string,
    host: string,
    active: boolean,
  ): Promise<void> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const schema = this.getSchema(actor, schemaId);
    const safeHost = schema.engine === 'mysql' ? assertValidMysqlHost(host || '%') : 'any';
    const adapter = this.adapterFactory(this.decryptConnection(schema));

    await adapter.setUserStatus(safeUser, safeHost, active);

    this.recordAudit(
      actor,
      active ? 'db_user.activate' : 'db_user.deactivate',
      'db_user',
      schema.id,
      `${schema.name}/${safeDb}/${safeUser}`,
      {
        database: safeDb,
        username: safeUser,
        host: safeHost,
        active,
      },
    );
  }

  async deleteDatabaseUser(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
    username: string,
    host: string,
  ): Promise<void> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const schema = this.getSchema(actor, schemaId);
    const safeHost = schema.engine === 'mysql' ? assertValidMysqlHost(host || '%') : 'any';
    const adapter = this.adapterFactory(this.decryptConnection(schema));

    await adapter.deleteUser(safeUser, safeHost);

    this.recordAudit(actor, 'db_user.delete', 'db_user', schema.id, `${schema.name}/${safeDb}/${safeUser}`, {
      database: safeDb,
      username: safeUser,
      host: safeHost,
    });
  }

  async updateDatabaseUserPrivileges(
    actor: AuthActor,
    schemaId: string,
    databaseName: string,
    username: string,
    input: UpdateDbUserPrivilegesInput,
  ): Promise<void> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const schema = this.getSchema(actor, schemaId);
    const safeHost = schema.engine === 'mysql' ? assertValidMysqlHost(input.host || '%') : 'any';
    const adapter = this.adapterFactory(this.decryptConnection(schema));

    await adapter.updateUserPrivileges({
      databaseName: safeDb,
      username: safeUser,
      host: safeHost,
      preset: input.preset,
      privileges: input.privileges ?? [],
    });

    this.recordAudit(
      actor,
      'db_user.update_privileges',
      'db_user',
      schema.id,
      `${schema.name}/${safeDb}/${safeUser}`,
      {
        database: safeDb,
        username: safeUser,
        host: safeHost,
        preset: input.preset,
        privileges: input.privileges ?? [],
      },
    );
  }

  listAuditLogs(actor: AuthActor, limit = 50): AuditLogRecord[] {
    return this.schemaRepo.listAuditLogsByActor(actor.userId, limit);
  }

  private assertHostAllowed(host: string): void {
    const lower = host.trim().toLowerCase();
    // Bloqueia sempre endpoint de metadata de cloud (AWS/GCP/Azure) contra SSRF
    if (lower === '169.254.169.254' || lower === 'metadata.google.internal') {
      throw new AppError(400, 'HOST_BLOCKED', 'Endereço de host não permitido por política de segurança.');
    }
    if (!this.config.ALLOW_PRIVATE_DB_HOSTS && isPrivateOrLoopbackHost(lower)) {
      throw new AppError(
        400,
        'PRIVATE_HOST_BLOCKED',
        'Conexões para endereços privados/localhost estão desabilitadas nesta configuração.',
      );
    }
  }

  private decryptConnection(schema: DbSchemaRecord): DecryptedSchemaConnection {
    return {
      id: schema.id,
      name: schema.name,
      engine: schema.engine,
      host: schema.host,
      port: schema.port,
      rootUsername: schema.rootUsername,
      rootPassword: decryptSecret(schema.encryptedPassword, this.config.VAULT_ENCRYPTION_KEY),
      sslMode: schema.sslMode,
      defaultDatabase: schema.defaultDatabase,
    };
  }

  private recordAudit(
    actor: AuthActor,
    action: string,
    resourceType: string,
    resourceId: string | null,
    targetLabel: string,
    metadata: Record<string, unknown>,
    status: 'success' | 'failure' = 'success',
  ): void {
    const safeMetadata = redactValue(metadata);
    this.schemaRepo.insertAuditLog({
      id: crypto.randomUUID(),
      actorId: actor.userId,
      actorEmail: actor.email,
      action,
      resourceType,
      resourceId,
      targetLabel,
      metadataJson: JSON.stringify(safeMetadata),
      status,
      createdAt: new Date().toISOString(),
    });
  }
}
