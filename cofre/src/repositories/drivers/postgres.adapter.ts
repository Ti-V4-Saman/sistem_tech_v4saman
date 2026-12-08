import pg from 'pg';
import type {
  ConnectionTestResult,
  CreateRemoteUserInput,
  DecryptedSchemaConnection,
  RemoteDatabaseInfo,
  RemoteDatabaseUser,
  ServerUserSummary,
  UpdatePrivilegesInput,
  UpdateRemoteUserInput,
} from '../../models/db-schema.model.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import {
  assertValidIdentifier,
  escapePgIdentifier,
  escapePgStringLiteral,
  isProtectedSystemAccount,
  isSystemDatabase,
  PG_ALLOWED_PRIVILEGES,
  type PrivilegePreset,
  resolvePrivileges,
} from '../../utils/sql-safety.js';
import type { DatabaseEngineAdapter } from './database-adapter.interface.js';

const { Client } = pg;

const PG_TABLE_PRIVS = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']);

function inferPgPreset(privileges: string[]): PrivilegePreset | 'none' {
  if (privileges.length === 0) return 'none';
  const set = new Set(privileges);
  if (PG_ALLOWED_PRIVILEGES.every((p) => set.has(p))) return 'admin';
  const rw = ['CONNECT', 'USAGE', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  if (rw.every((p) => set.has(p)) && !set.has('CREATE') && !set.has('TRUNCATE')) return 'readwrite';
  if (set.has('SELECT') && !set.has('INSERT') && !set.has('UPDATE') && !set.has('DELETE')) return 'readonly';
  return 'custom';
}

const PG_TLS_ERROR_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);

function isPgTlsFallbackError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  if (PG_TLS_ERROR_CODES.has(code)) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('does not support ssl') ||
    msg.includes('self-signed') ||
    msg.includes('certificate') ||
    msg.includes('tls')
  );
}

function mapPgError(err: unknown, fallbackMessage: string): AppError {
  if (err instanceof AppError) return err;
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';

  logger.warn({
    message: 'postgres_adapter_error',
    action: 'postgres_query',
    errorCode: code || 'UNKNOWN',
  });

  if (code === 'ECONNREFUSED') {
    return new AppError(502, 'DB_CONN_REFUSED', 'Conexão recusada pelo servidor PostgreSQL. Verifique se o serviço está ativo e ouvindo nesta porta.');
  }
  if (code === 'ETIMEDOUT' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return new AppError(502, 'DB_TIMEOUT', 'Tempo limite esgotado ao conectar no PostgreSQL. Verifique firewall e rede.');
  }
  if (code === 'ENOTFOUND') {
    return new AppError(502, 'DB_HOST_NOT_FOUND', 'Host do servidor PostgreSQL não encontrado (erro de DNS).');
  }
  if (code === '28P01' || code === '28000') {
    return new AppError(401, 'DB_AUTH_FAILED', 'Falha de autenticação ou pg_hba.conf bloqueou a conexão no PostgreSQL.');
  }
  if (code === '3D000') {
    return new AppError(400, 'DB_NOT_FOUND', 'O banco de manutenção informado não existe no servidor PostgreSQL.');
  }
  if (isPgTlsFallbackError(err)) {
    return new AppError(
      502,
      'DB_TLS_CERT_ERROR',
      'Falha na verificação do certificado SSL/TLS do PostgreSQL. Altere o modo SSL para "Desativado" ou "Preferencial".',
    );
  }
  if (code === '42710') {
    return new AppError(409, 'DB_USER_EXISTS', 'Já existe uma role/usuário com este nome no PostgreSQL.');
  }
  if (code === '42704') {
    return new AppError(404, 'DB_USER_NOT_FOUND', 'Usuário/role não encontrado no servidor PostgreSQL.');
  }
  if (code === '2BP01') {
    return new AppError(
      409,
      'DB_USER_HAS_DEPENDENCIES',
      'Não é possível excluir este usuário porque ele ainda possui objetos ou privilégios dependentes no PostgreSQL. Revogue as permissões ou reatribua os objetos antes.',
    );
  }
  if (code === '42501') {
    return new AppError(403, 'DB_INSUFFICIENT_PRIVILEGES', 'O usuário conectado não possui privilégios administrativos suficientes no PostgreSQL.');
  }
  return new AppError(502, 'DB_OPERATION_FAILED', `${fallbackMessage}${code ? ` (${code})` : ''}`);
}

export class PostgresAdapter implements DatabaseEngineAdapter {
  constructor(private readonly conn: DecryptedSchemaConnection) {}

  private createClient(databaseOverride: string | undefined, useSsl: boolean): pg.Client {
    return new Client({
      host: this.conn.host,
      port: this.conn.port,
      user: this.conn.rootUsername,
      password: this.conn.rootPassword,
      database: databaseOverride || this.conn.defaultDatabase || 'postgres',
      ssl: useSsl ? { rejectUnauthorized: true } : false,
      connectionTimeoutMillis: 8000,
      query_timeout: 15000,
    });
  }

  private async withClient<T>(databaseOverride: string | undefined, fn: (client: pg.Client) => Promise<T>): Promise<T> {
    let client: pg.Client;
    if (this.conn.sslMode === 'disabled') {
      client = this.createClient(databaseOverride, false);
      await client.connect();
    } else if (this.conn.sslMode === 'require') {
      client = this.createClient(databaseOverride, true);
      await client.connect();
    } else {
      client = this.createClient(databaseOverride, true);
      try {
        await client.connect();
      } catch (sslErr) {
        await client.end().catch(() => undefined);
        if (isPgTlsFallbackError(sslErr)) {
          client = this.createClient(databaseOverride, false);
          await client.connect();
        } else {
          throw sslErr;
        }
      }
    }

    try {
      return await fn(client);
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      return await this.withClient(undefined, async (client) => {
        const res = await client.query<{ version: string; current_user: string }>(
          'SELECT version() AS version, current_user AS current_user',
        );
        const row = res.rows[0];
        const shortVersion = row?.version ? row.version.split(',')[0] ?? row.version : 'PostgreSQL';
        return {
          connected: true,
          serverVersion: shortVersion,
          connectedAs: row?.current_user ?? this.conn.rootUsername,
          latencyMs: Date.now() - started,
        };
      });
    } catch (err) {
      throw mapPgError(err, 'Não foi possível testar a conexão com o servidor PostgreSQL.');
    }
  }

  async listDatabases(): Promise<RemoteDatabaseInfo[]> {
    try {
      return await this.withClient(undefined, async (client) => {
        const res = await client.query<{
          name: string;
          size_bytes: string | null;
          owner: string | null;
        }>(
          `SELECT d.datname AS name,
                  pg_catalog.pg_database_size(d.datname)::text AS size_bytes,
                  pg_catalog.pg_get_userbyid(d.datdba) AS owner
           FROM pg_catalog.pg_database d
           WHERE NOT d.datistemplate
           ORDER BY d.datname ASC`,
        );

        return res.rows.map((row) => ({
          name: row.name,
          isSystem: isSystemDatabase('postgres', row.name),
          sizeBytes: row.size_bytes !== null ? Number(row.size_bytes) : null,
          tableCount: null,
          owner: row.owner,
        }));
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao listar os bancos de dados do servidor PostgreSQL.');
    }
  }

  async listServerUsers(): Promise<ServerUserSummary[]> {
    try {
      return await this.withClient(undefined, async (client) => {
        const res = await client.query<{
          rolname: string;
          rolcanlogin: boolean;
          rolsuper: boolean;
          rolconnlimit: number;
          rolvaliduntil: Date | string | null;
          databases: string[] | null;
        }>(
          `SELECT r.rolname,
                  r.rolcanlogin,
                  r.rolsuper,
                  r.rolconnlimit,
                  r.rolvaliduntil,
                  ARRAY(
                    SELECT d.datname
                    FROM pg_catalog.pg_database d
                    WHERE NOT d.datistemplate
                      AND pg_catalog.has_database_privilege(r.rolname, d.datname, 'CONNECT')
                    ORDER BY d.datname ASC
                  ) AS databases
           FROM pg_catalog.pg_roles r
           WHERE r.rolname NOT LIKE 'pg_%'
           ORDER BY r.rolname ASC`,
        );

        return res.rows.map((role) => ({
          username: role.rolname,
          host: 'any',
          isActive: Boolean(role.rolcanlogin),
          isProtected: isProtectedSystemAccount('postgres', role.rolname, this.conn.rootUsername),
          isSuperuser: Boolean(role.rolsuper),
          connectionLimit: role.rolconnlimit >= 0 ? role.rolconnlimit : null,
          validUntil:
            role.rolvaliduntil instanceof Date
              ? role.rolvaliduntil.toISOString()
              : typeof role.rolvaliduntil === 'string'
                ? role.rolvaliduntil
                : null,
          databases: Array.isArray(role.databases) ? role.databases : [],
        }));
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao listar os usuários do servidor PostgreSQL.');
    }
  }

  async listUsers(databaseName: string): Promise<RemoteDatabaseUser[]> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    try {
      return await this.withClient(safeDb, async (client) => {
        const rolesRes = await client.query<{
          rolname: string;
          rolcanlogin: boolean;
          rolsuper: boolean;
          rolconnlimit: number;
          rolvaliduntil: Date | string | null;
          can_connect: boolean;
          can_create_db: boolean;
          can_use_public: boolean;
          can_create_public: boolean;
        }>(
          `SELECT r.rolname,
                  r.rolcanlogin,
                  r.rolsuper,
                  r.rolconnlimit,
                  r.rolvaliduntil,
                  pg_catalog.has_database_privilege(r.rolname, $1, 'CONNECT') AS can_connect,
                  pg_catalog.has_database_privilege(r.rolname, $1, 'CREATE') AS can_create_db,
                  COALESCE(pg_catalog.has_schema_privilege(r.rolname, 'public', 'USAGE'), false) AS can_use_public,
                  COALESCE(pg_catalog.has_schema_privilege(r.rolname, 'public', 'CREATE'), false) AS can_create_public
           FROM pg_catalog.pg_roles r
           WHERE r.rolname NOT LIKE 'pg_%'
           ORDER BY r.rolname ASC`,
          [safeDb],
        );

        const tablePrivsRes = await client.query<{ grantee: string; privilege_type: string }>(
          `SELECT DISTINCT grantee, privilege_type
           FROM information_schema.role_table_grants
           WHERE table_schema = 'public'`,
        );

        const tablePrivMap = new Map<string, Set<string>>();
        for (const row of tablePrivsRes.rows) {
          const existing = tablePrivMap.get(row.grantee) ?? new Set<string>();
          existing.add(row.privilege_type.toUpperCase());
          tablePrivMap.set(row.grantee, existing);
        }

        return rolesRes.rows.map((role) => {
          const privileges = new Set<string>();
          if (role.rolsuper) {
            for (const p of PG_ALLOWED_PRIVILEGES) {
              privileges.add(p);
            }
          } else {
            if (role.can_connect) privileges.add('CONNECT');
            if (role.can_use_public) privileges.add('USAGE');
            if (role.can_create_db || role.can_create_public) privileges.add('CREATE');
            const tableSet = tablePrivMap.get(role.rolname);
            if (tableSet) {
              for (const p of tableSet) {
                if (PG_TABLE_PRIVS.has(p)) {
                  privileges.add(p);
                }
              }
            }
          }

          const privList = Array.from(privileges);
          const validUntilIso =
            role.rolvaliduntil instanceof Date
              ? role.rolvaliduntil.toISOString()
              : typeof role.rolvaliduntil === 'string'
                ? role.rolvaliduntil
                : null;

          return {
            username: role.rolname,
            host: 'any',
            isActive: Boolean(role.rolcanlogin),
            isProtected: isProtectedSystemAccount('postgres', role.rolname, this.conn.rootUsername),
            isSuperuser: Boolean(role.rolsuper),
            hasDatabaseAccess: role.rolsuper || role.can_connect || privList.length > 0,
            privileges: privList,
            preset: inferPgPreset(privList),
            connectionLimit: role.rolconnlimit >= 0 ? role.rolconnlimit : null,
            validUntil: validUntilIso,
          };
        });
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao listar os usuários do banco PostgreSQL.');
    }
  }

  async createUser(input: CreateRemoteUserInput): Promise<void> {
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    if (isProtectedSystemAccount('postgres', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido criar uma role reservada do PostgreSQL.');
    }

    const userId = escapePgIdentifier(safeUser, 'Usuário');
    const passLiteral = escapePgStringLiteral(input.password);
    const clauses = [`LOGIN`, `PASSWORD ${passLiteral}`];

    if (input.connectionLimit !== undefined && input.connectionLimit !== null) {
      clauses.push(`CONNECTION LIMIT ${Math.max(-1, Math.floor(input.connectionLimit))}`);
    }
    if (input.validUntil) {
      clauses.push(`VALID UNTIL ${escapePgStringLiteral(input.validUntil)}`);
    }

    try {
      await this.withClient(undefined, async (client) => {
        await client.query(`CREATE ROLE ${userId} WITH ${clauses.join(' ')}`);
      });

      const resolvedPrivs = resolvePrivileges('postgres', input.preset, input.privileges);
      if (resolvedPrivs.length > 0) {
        await this.updateUserPrivileges({
          databaseName: input.databaseName,
          username: safeUser,
          host: 'any',
          preset: input.preset,
          privileges: resolvedPrivs,
        });
      }
    } catch (err) {
      throw mapPgError(err, 'Erro ao criar usuário no servidor PostgreSQL.');
    }
  }

  async updateUser(input: UpdateRemoteUserInput): Promise<void> {
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const userId = escapePgIdentifier(safeUser, 'Usuário');
    const clauses: string[] = [];

    if (input.newPassword) {
      clauses.push(`PASSWORD ${escapePgStringLiteral(input.newPassword)}`);
    }
    if (input.connectionLimit !== undefined) {
      const limitVal = input.connectionLimit === null ? -1 : Math.max(-1, Math.floor(input.connectionLimit));
      clauses.push(`CONNECTION LIMIT ${limitVal}`);
    }
    if (input.validUntil !== undefined) {
      if (input.validUntil === null || input.validUntil === '') {
        clauses.push(`VALID UNTIL 'infinity'`);
      } else {
        clauses.push(`VALID UNTIL ${escapePgStringLiteral(input.validUntil)}`);
      }
    }

    if (clauses.length === 0) {
      return;
    }

    try {
      await this.withClient(undefined, async (client) => {
        await client.query(`ALTER ROLE ${userId} WITH ${clauses.join(' ')}`);
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao atualizar usuário no servidor PostgreSQL.');
    }
  }

  async setUserStatus(username: string, _host: string, active: boolean): Promise<void> {
    const safeUser = assertValidIdentifier(username, 'Usuário');
    if (isProtectedSystemAccount('postgres', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido inativar a conta administrativa conectada ou contas do sistema.');
    }
    const userId = escapePgIdentifier(safeUser, 'Usuário');
    const clause = active ? 'LOGIN' : 'NOLOGIN';

    try {
      await this.withClient(undefined, async (client) => {
        await client.query(`ALTER ROLE ${userId} WITH ${clause}`);
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao alterar status do usuário no servidor PostgreSQL.');
    }
  }

  async deleteUser(username: string, _host: string): Promise<void> {
    const safeUser = assertValidIdentifier(username, 'Usuário');
    if (isProtectedSystemAccount('postgres', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido excluir a conta administrativa conectada ou contas internas do PostgreSQL.');
    }
    const userId = escapePgIdentifier(safeUser, 'Usuário');

    try {
      await this.withClient(undefined, async (client) => {
        await client.query(`DROP ROLE ${userId}`);
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao excluir usuário do servidor PostgreSQL.');
    }
  }

  async updateUserPrivileges(input: UpdatePrivilegesInput): Promise<void> {
    const safeDb = assertValidIdentifier(input.databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const resolvedPrivs = resolvePrivileges('postgres', input.preset, input.privileges);

    if (isProtectedSystemAccount('postgres', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido alterar privilégios da conta administrativa ou do sistema.');
    }

    const dbId = escapePgIdentifier(safeDb, 'Banco de dados');
    const userId = escapePgIdentifier(safeUser, 'Usuário');
    const privSet = new Set(resolvedPrivs);

    const statements: string[] = [
      `REVOKE ALL PRIVILEGES ON DATABASE ${dbId} FROM ${userId}`,
      `REVOKE ALL PRIVILEGES ON SCHEMA public FROM ${userId}`,
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${userId}`,
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${userId}`,
    ];

    const dbPrivs: string[] = [];
    if (privSet.has('CONNECT')) dbPrivs.push('CONNECT');
    if (privSet.has('CREATE')) dbPrivs.push('CREATE');
    if (dbPrivs.length > 0) {
      statements.push(`GRANT ${dbPrivs.join(', ')} ON DATABASE ${dbId} TO ${userId}`);
    }

    const schemaPrivs: string[] = [];
    if (privSet.has('USAGE')) schemaPrivs.push('USAGE');
    if (privSet.has('CREATE')) schemaPrivs.push('CREATE');
    if (schemaPrivs.length > 0) {
      statements.push(`GRANT ${schemaPrivs.join(', ')} ON SCHEMA public TO ${userId}`);
    }

    const tablePrivs = resolvedPrivs.filter((p) => PG_TABLE_PRIVS.has(p));
    if (tablePrivs.length > 0) {
      const joined = tablePrivs.join(', ');
      statements.push(`GRANT ${joined} ON ALL TABLES IN SCHEMA public TO ${userId}`);
      statements.push(
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ${joined} ON TABLES TO ${userId}`,
      );

      if (privSet.has('INSERT') || privSet.has('UPDATE')) {
        statements.push(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${userId}`);
        statements.push(
          `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${userId}`,
        );
      }
    }

    try {
      await this.withClient(safeDb, async (client) => {
        for (const ddl of statements) {
          await client.query(ddl);
        }
      });
    } catch (err) {
      throw mapPgError(err, 'Erro ao atualizar permissões no servidor PostgreSQL.');
    }
  }
}
