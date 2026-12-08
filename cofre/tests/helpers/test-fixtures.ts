import type { AppConfig } from '../../src/config/env.js';
import type {
  CreateRemoteUserInput,
  DecryptedSchemaConnection,
  RemoteDatabaseInfo,
  RemoteDatabaseUser,
  UpdatePrivilegesInput,
  UpdateRemoteUserInput,
} from '../../src/models/db-schema.model.js';
import type { DatabaseEngineAdapter } from '../../src/repositories/drivers/database-adapter.interface.js';
import { AppError } from '../../src/utils/errors.js';
import { isProtectedSystemAccount, resolvePrivileges } from '../../src/utils/sql-safety.js';

export function buildTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    APP_ENV: 'test',
    APP_PORT: 0,
    APP_HOST: '127.0.0.1',
    APP_ORIGIN: 'http://localhost:5173',
    allowedOrigins: ['http://localhost:5173'],
    COFRE_DB_PATH: ':memory:',
    SESSION_SECRET: 'a'.repeat(64),
    VAULT_ENCRYPTION_KEY: '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff',
    ALLOW_PRIVATE_DB_HOSTS: true,
    ...overrides,
  };
}

export function createInMemoryAdapterFactory() {
  const stateBySchemaId = new Map<
    string,
    {
      databases: RemoteDatabaseInfo[];
      users: Map<
        string,
        Omit<RemoteDatabaseUser, 'hasDatabaseAccess' | 'privileges' | 'preset'> & {
          grantsByDb: Map<string, { preset: RemoteDatabaseUser['preset']; privileges: string[] }>;
        }
      >;
    }
  >();

  return (conn: DecryptedSchemaConnection): DatabaseEngineAdapter => {
    let state = stateBySchemaId.get(conn.id);
    if (!state) {
      const rootGrants = new Map<string, { preset: RemoteDatabaseUser['preset']; privileges: string[] }>();
      const adminPrivs = resolvePrivileges(conn.engine, 'admin');
      rootGrants.set('erp_prod', { preset: 'admin', privileges: adminPrivs });
      rootGrants.set('financeiro_db', { preset: 'admin', privileges: adminPrivs });

      const users = new Map<
        string,
        Omit<RemoteDatabaseUser, 'hasDatabaseAccess' | 'privileges' | 'preset'> & {
          grantsByDb: Map<string, { preset: RemoteDatabaseUser['preset']; privileges: string[] }>;
        }
      >();
      users.set(`${conn.rootUsername}@%`, {
        username: conn.rootUsername,
        host: conn.engine === 'mysql' ? '%' : 'any',
        isActive: true,
        isProtected: true,
        isSuperuser: true,
        connectionLimit: null,
        validUntil: null,
        grantsByDb: rootGrants,
      });
      state = {
        databases: [
          {
            name: 'erp_prod',
            isSystem: false,
            sizeBytes: 1024 * 1024 * 18,
            tableCount: 42,
            owner: conn.rootUsername,
          },
          {
            name: 'financeiro_db',
            isSystem: false,
            sizeBytes: 1024 * 1024 * 9,
            tableCount: 19,
            owner: conn.rootUsername,
          },
          {
            name: 'mysql',
            isSystem: true,
            sizeBytes: 1024 * 512,
            tableCount: 30,
            owner: null,
          },
        ],
        users,
      };
      stateBySchemaId.set(conn.id, state);
    }

    const currentState = state;

    return {
      async testConnection() {
        return {
          connected: true,
          serverVersion: conn.engine === 'mysql' ? '8.0.39-MySQL' : 'PostgreSQL 16.4',
          connectedAs: `${conn.rootUsername}@localhost`,
          latencyMs: 6,
        };
      },
      async listDatabases() {
        return [...currentState.databases];
      },
      async listServerUsers() {
        return Array.from(currentState.users.values()).map((u) => ({
          username: u.username,
          host: u.host,
          isActive: u.isActive,
          isProtected: u.isProtected,
          isSuperuser: u.isSuperuser,
          connectionLimit: u.connectionLimit,
          validUntil: u.validUntil,
          databases: Array.from(u.grantsByDb.keys()),
        }));
      },
      async listUsers(databaseName: string) {
        return Array.from(currentState.users.values()).map(({ grantsByDb, ...rest }) => {
          const grant = grantsByDb.get(databaseName);
          return {
            ...rest,
            hasDatabaseAccess: rest.isSuperuser || Boolean(grant && grant.privileges.length > 0),
            privileges: grant ? grant.privileges : [],
            preset: grant ? grant.preset : 'none',
          };
        });
      },
      async createUser(input: CreateRemoteUserInput) {
        if (isProtectedSystemAccount(conn.engine, input.username, conn.rootUsername)) {
          throw new AppError(403, 'PROTECTED_ACCOUNT', 'Conta protegida.');
        }
        const host = conn.engine === 'mysql' ? input.host : 'any';
        const privs = resolvePrivileges(conn.engine, input.preset, input.privileges);
        const grantsByDb = new Map<string, { preset: RemoteDatabaseUser['preset']; privileges: string[] }>();
        if (privs.length > 0) {
          grantsByDb.set(input.databaseName, { preset: input.preset, privileges: privs });
        }
        currentState.users.set(`${input.username}@${host}`, {
          username: input.username,
          host,
          isActive: true,
          isProtected: false,
          isSuperuser: false,
          connectionLimit: input.connectionLimit ?? null,
          validUntil: input.validUntil ?? null,
          grantsByDb,
        });
      },
      async updateUser(input: UpdateRemoteUserInput) {
        const host = conn.engine === 'mysql' ? input.host : 'any';
        const key = `${input.username}@${host}`;
        const existing = currentState.users.get(key);
        if (!existing) throw new AppError(404, 'DB_USER_NOT_FOUND', 'Usuário não encontrado.');
        if (input.connectionLimit !== undefined) existing.connectionLimit = input.connectionLimit;
        if (input.validUntil !== undefined) existing.validUntil = input.validUntil;
      },
      async setUserStatus(username: string, host: string, active: boolean) {
        if (isProtectedSystemAccount(conn.engine, username, conn.rootUsername)) {
          throw new AppError(403, 'PROTECTED_ACCOUNT', 'Conta protegida.');
        }
        const resolvedHost = conn.engine === 'mysql' ? host : 'any';
        const existing = currentState.users.get(`${username}@${resolvedHost}`);
        if (!existing) throw new AppError(404, 'DB_USER_NOT_FOUND', 'Usuário não encontrado.');
        existing.isActive = active;
      },
      async deleteUser(username: string, host: string) {
        if (isProtectedSystemAccount(conn.engine, username, conn.rootUsername)) {
          throw new AppError(403, 'PROTECTED_ACCOUNT', 'Conta protegida.');
        }
        const resolvedHost = conn.engine === 'mysql' ? host : 'any';
        currentState.users.delete(`${username}@${resolvedHost}`);
      },
      async updateUserPrivileges(input: UpdatePrivilegesInput) {
        if (isProtectedSystemAccount(conn.engine, input.username, conn.rootUsername)) {
          throw new AppError(403, 'PROTECTED_ACCOUNT', 'Conta protegida.');
        }
        const resolvedHost = conn.engine === 'mysql' ? input.host : 'any';
        const existing = currentState.users.get(`${input.username}@${resolvedHost}`);
        if (!existing) throw new AppError(404, 'DB_USER_NOT_FOUND', 'Usuário não encontrado.');
        const privs = resolvePrivileges(conn.engine, input.preset, input.privileges);
        if (privs.length > 0) {
          existing.grantsByDb.set(input.databaseName, { preset: input.preset, privileges: privs });
        } else {
          existing.grantsByDb.delete(input.databaseName);
        }
      },
    };
  };
}
