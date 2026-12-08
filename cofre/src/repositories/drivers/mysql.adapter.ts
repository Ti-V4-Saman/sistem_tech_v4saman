import mysql from 'mysql2/promise';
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
  assertValidMysqlHost,
  escapeMysqlIdentifier,
  escapeMysqlStringLiteral,
  isProtectedSystemAccount,
  isSystemDatabase,
  MYSQL_ALLOWED_PRIVILEGES,
  type PrivilegePreset,
  resolvePrivileges,
} from '../../utils/sql-safety.js';
import type { DatabaseEngineAdapter } from './database-adapter.interface.js';

const MYSQL_DB_COLUMN_TO_PRIV: Record<string, string> = {
  Select_priv: 'SELECT',
  Insert_priv: 'INSERT',
  Update_priv: 'UPDATE',
  Delete_priv: 'DELETE',
  Create_priv: 'CREATE',
  Drop_priv: 'DROP',
  Alter_priv: 'ALTER',
  Index_priv: 'INDEX',
  References_priv: 'REFERENCES',
  Create_tmp_table_priv: 'CREATE TEMPORARY TABLES',
  Lock_tables_priv: 'LOCK TABLES',
  Execute_priv: 'EXECUTE',
  Create_view_priv: 'CREATE VIEW',
  Show_view_priv: 'SHOW VIEW',
  Create_routine_priv: 'CREATE ROUTINE',
  Alter_routine_priv: 'ALTER ROUTINE',
  Event_priv: 'EVENT',
  Trigger_priv: 'TRIGGER',
};

function inferMysqlPreset(privileges: string[]): PrivilegePreset | 'none' {
  if (privileges.length === 0) return 'none';
  const set = new Set(privileges);
  if (MYSQL_ALLOWED_PRIVILEGES.every((p) => set.has(p))) return 'admin';
  const rw = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  if (rw.every((p) => set.has(p)) && !set.has('DROP') && !set.has('ALTER')) return 'readwrite';
  if (set.has('SELECT') && set.size <= 2 && (!set.has('INSERT') && !set.has('UPDATE') && !set.has('DELETE'))) {
    return 'readonly';
  }
  return 'custom';
}

const TLS_ERROR_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'HANDSHAKE_NO_SSL_SUPPORT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);

function extractErrorMeta(err: unknown): { code: string; errno: number; message: string } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const errno =
    typeof err === 'object' && err !== null && 'errno' in err ? Number((err as { errno?: unknown }).errno ?? 0) : 0;
  const message = err instanceof Error ? err.message : '';
  return { code, errno, message };
}

function isTlsFallbackError(err: unknown): boolean {
  const { code, message } = extractErrorMeta(err);
  if (TLS_ERROR_CODES.has(code)) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('ssl') ||
    lower.includes('tls') ||
    lower.includes('certificate') ||
    lower.includes('self-signed') ||
    lower.includes('secure connection')
  );
}

function mapMysqlError(err: unknown, fallbackMessage: string): AppError {
  if (err instanceof AppError) return err;
  const { code, errno } = extractErrorMeta(err);

  logger.warn({
    message: 'mysql_adapter_error',
    action: 'mysql_query',
    errorCode: code || String(errno || 'UNKNOWN'),
    meta: { errno },
  });

  if (code === 'ECONNREFUSED') {
    return new AppError(
      502,
      'DB_CONN_REFUSED',
      'Conexão recusada pelo servidor MySQL. Verifique se o serviço está ativo e ouvindo nesta porta.',
    );
  }
  if (code === 'ETIMEDOUT' || code === 'PROTOCOL_SEQUENCE_TIMEOUT' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return new AppError(
      502,
      'DB_TIMEOUT',
      'Tempo limite esgotado ao conectar no MySQL. Verifique o firewall do servidor e se a porta está liberada.',
    );
  }
  if (code === 'ENOTFOUND') {
    return new AppError(502, 'DB_HOST_NOT_FOUND', 'Host do servidor MySQL não encontrado (erro de DNS).');
  }
  if (code === 'ECONNRESET' || code === 'PROTOCOL_CONNECTION_LOST') {
    return new AppError(502, 'DB_CONN_LOST', 'A conexão foi encerrada pelo servidor MySQL durante o handshake.');
  }
  if (code === 'ER_HOST_NOT_PRIVILEGED' || errno === 1130) {
    return new AppError(
      403,
      'DB_HOST_NOT_ALLOWED',
      'Seu IP não tem permissão para conectar neste MySQL (erro 1130). Libere o host remoto do usuário root (ex.: root@%).',
    );
  }
  if (code === 'ER_ACCESS_DENIED_ERROR' || errno === 1045) {
    return new AppError(401, 'DB_AUTH_FAILED', 'Usuário ou senha recusados pelo servidor MySQL (erro 1045).');
  }
  if (code === 'ER_BAD_DB_ERROR' || errno === 1049) {
    return new AppError(400, 'DB_NOT_FOUND', 'O banco de manutenção informado não existe neste servidor MySQL (erro 1049).');
  }
  if (code === 'ER_NOT_SUPPORTED_AUTH_MODE' || errno === 1251) {
    return new AppError(
      400,
      'DB_AUTH_PLUGIN_UNSUPPORTED',
      'Plugin de autenticação do usuário MySQL não suportado pelo cliente (erro 1251).',
    );
  }
  if (code === 'ER_SECURE_TRANSPORT_REQUIRED' || errno === 3159) {
    return new AppError(
      403,
      'DB_TLS_REQUIRED',
      'O servidor MySQL exige conexão criptografada (require_secure_transport=ON), mas o certificado SSL não pôde ser verificado.',
    );
  }
  if (isTlsFallbackError(err)) {
    return new AppError(
      502,
      'DB_TLS_CERT_ERROR',
      'Falha na verificação do certificado SSL/TLS do MySQL (certificado autoassinado ou incompatível com o IP). Altere o modo SSL para "Desativado" ou "Preferencial".',
    );
  }
  if (code === 'ER_CANNOT_USER' || errno === 1396) {
    return new AppError(409, 'DB_USER_OPERATION_CONFLICT', 'Não foi possível concluir a operação: o usuário já existe ou não foi encontrado no MySQL.');
  }
  if (code === 'ER_PASSWORD_NO_MATCH' || errno === 1819) {
    return new AppError(400, 'DB_WEAK_PASSWORD', 'A senha não atende à política de complexidade exigida pelo servidor MySQL.');
  }
  if (code === 'ER_DBACCESS_DENIED_ERROR' || code === 'ER_SPECIFIC_ACCESS_DENIED_ERROR' || errno === 1227) {
    return new AppError(403, 'DB_INSUFFICIENT_PRIVILEGES', 'O usuário conectado não possui privilégios administrativos suficientes neste servidor MySQL.');
  }
  return new AppError(502, 'DB_OPERATION_FAILED', `${fallbackMessage}${code ? ` (${code})` : ''}`);
}

export class MySqlAdapter implements DatabaseEngineAdapter {
  constructor(private readonly conn: DecryptedSchemaConnection) {}

  private async openConnection(useSsl: boolean): Promise<mysql.Connection> {
    return mysql.createConnection({
      host: this.conn.host,
      port: this.conn.port,
      user: this.conn.rootUsername,
      password: this.conn.rootPassword,
      database: this.conn.defaultDatabase || undefined,
      ssl: useSsl ? { rejectUnauthorized: true } : undefined,
      connectTimeout: 8000,
      multipleStatements: false,
    });
  }

  private async withConnection<T>(fn: (client: mysql.Connection) => Promise<T>): Promise<T> {
    let client: mysql.Connection | null = null;
    try {
      if (this.conn.sslMode === 'disabled') {
        client = await this.openConnection(false);
      } else if (this.conn.sslMode === 'require') {
        client = await this.openConnection(true);
      } else {
        try {
          client = await this.openConnection(true);
        } catch (sslErr) {
          if (isTlsFallbackError(sslErr)) {
            client = await this.openConnection(false);
          } else {
            throw sslErr;
          }
        }
      }
      return await fn(client);
    } finally {
      if (client) {
        await client.end().catch(() => undefined);
      }
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      return await this.withConnection(async (client) => {
        const [rows] = await client.query('SELECT VERSION() AS version, CURRENT_USER() AS currentUser');
        const first = (rows as Array<{ version: string; currentUser: string }>)[0];
        return {
          connected: true,
          serverVersion: first?.version ?? 'MySQL',
          connectedAs: first?.currentUser ?? this.conn.rootUsername,
          latencyMs: Date.now() - started,
        };
      });
    } catch (err) {
      throw mapMysqlError(err, 'Não foi possível testar a conexão com o servidor MySQL.');
    }
  }

  async listDatabases(): Promise<RemoteDatabaseInfo[]> {
    try {
      return await this.withConnection(async (client) => {
        const [dbRows] = await client.query('SHOW DATABASES');
        const names = (dbRows as Array<Record<string, string>>)
          .map((row) => Object.values(row)[0] ?? '')
          .filter(Boolean);

        const statsMap = new Map<string, { sizeBytes: number; tableCount: number }>();
        try {
          const [statRows] = await client.query(
            `SELECT TABLE_SCHEMA AS dbName,
                    COUNT(*) AS tableCount,
                    COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS sizeBytes
             FROM information_schema.TABLES
             GROUP BY TABLE_SCHEMA`,
          );
          for (const row of statRows as Array<{ dbName: string; tableCount: number; sizeBytes: number }>) {
            statsMap.set(row.dbName, {
              tableCount: Number(row.tableCount ?? 0),
              sizeBytes: Number(row.sizeBytes ?? 0),
            });
          }
        } catch {
          // Alguns servidores restringem leitura agregada em information_schema; lista de bancos segue funcional.
        }

        return names
          .sort((a, b) => a.localeCompare(b))
          .map((name) => {
            const stat = statsMap.get(name);
            return {
              name,
              isSystem: isSystemDatabase('mysql', name),
              sizeBytes: stat ? stat.sizeBytes : 0,
              tableCount: stat ? stat.tableCount : 0,
              owner: null,
            };
          });
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao listar os bancos de dados do servidor MySQL.');
    }
  }

  async listServerUsers(): Promise<ServerUserSummary[]> {
    try {
      return await this.withConnection(async (client) => {
        let userRows: Array<Record<string, unknown>> = [];
        try {
          const [rows] = await client.query(
            `SELECT User, Host, account_locked, Super_priv, max_user_connections
             FROM mysql.user
             ORDER BY User ASC, Host ASC`,
          );
          userRows = rows as Array<Record<string, unknown>>;
        } catch {
          const [rows] = await client.query(
            `SELECT User, Host, Super_priv, max_user_connections
             FROM mysql.user
             ORDER BY User ASC, Host ASC`,
          );
          userRows = rows as Array<Record<string, unknown>>;
        }

        const [dbRows] = await client.query('SELECT User, Host, Db FROM mysql.db ORDER BY Db ASC');
        const dbMap = new Map<string, Set<string>>();
        for (const row of dbRows as Array<{ User: string; Host: string; Db: string }>) {
          const key = `${row.User}@${row.Host}`;
          const existing = dbMap.get(key) ?? new Set<string>();
          if (row.Db) existing.add(row.Db);
          dbMap.set(key, existing);
        }

        return userRows.map((u) => {
          const username = String(u.User ?? '');
          const host = String(u.Host ?? '%');
          const key = `${username}@${host}`;
          const maxConn = Number(u.max_user_connections ?? 0);
          return {
            username,
            host,
            isActive: String(u.account_locked ?? 'N') !== 'Y',
            isProtected: isProtectedSystemAccount('mysql', username, this.conn.rootUsername),
            isSuperuser: String(u.Super_priv ?? 'N') === 'Y',
            connectionLimit: maxConn > 0 ? maxConn : null,
            validUntil: null,
            databases: Array.from(dbMap.get(key) ?? []),
          };
        });
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao listar os usuários do servidor MySQL.');
    }
  }

  async listUsers(databaseName: string): Promise<RemoteDatabaseUser[]> {
    const safeDb = assertValidIdentifier(databaseName, 'Banco de dados');
    try {
      return await this.withConnection(async (client) => {
        let userRows: Array<Record<string, unknown>> = [];
        try {
          const [rows] = await client.query(
            `SELECT User, Host, account_locked, Super_priv, max_user_connections,
                    Select_priv, Insert_priv, Update_priv, Delete_priv, Create_priv, Drop_priv,
                    Alter_priv, Index_priv, References_priv, Create_tmp_table_priv, Lock_tables_priv,
                    Execute_priv, Create_view_priv, Show_view_priv, Create_routine_priv,
                    Alter_routine_priv, Event_priv, Trigger_priv
             FROM mysql.user
             ORDER BY User ASC, Host ASC`,
          );
          userRows = rows as Array<Record<string, unknown>>;
        } catch {
          const [rows] = await client.query(
            `SELECT User, Host, Super_priv, max_user_connections,
                    Select_priv, Insert_priv, Update_priv, Delete_priv, Create_priv, Drop_priv,
                    Alter_priv, Index_priv, References_priv, Create_tmp_table_priv, Lock_tables_priv,
                    Execute_priv, Create_view_priv, Show_view_priv, Create_routine_priv,
                    Alter_routine_priv, Event_priv, Trigger_priv
             FROM mysql.user
             ORDER BY User ASC, Host ASC`,
          );
          userRows = rows as Array<Record<string, unknown>>;
        }

        const [dbPrivRows] = await client.execute(
          `SELECT * FROM mysql.db WHERE Db = ?`,
          [safeDb],
        );

        const dbPrivByAccount = new Map<string, Record<string, unknown>>();
        for (const row of dbPrivRows as Array<Record<string, unknown>>) {
          const key = `${String(row.User ?? '')}@${String(row.Host ?? '')}`;
          dbPrivByAccount.set(key, row);
        }

        return userRows.map((u) => {
          const username = String(u.User ?? '');
          const host = String(u.Host ?? '%');
          const key = `${username}@${host}`;
          const dbRow = dbPrivByAccount.get(key);
          const isSuperuser = String(u.Super_priv ?? 'N') === 'Y';
          const isActive = String(u.account_locked ?? 'N') !== 'Y';

          const privileges: string[] = [];
          for (const [col, privName] of Object.entries(MYSQL_DB_COLUMN_TO_PRIV)) {
            const hasDbPriv = dbRow ? String(dbRow[col] ?? 'N') === 'Y' : false;
            const hasGlobalPriv = String(u[col] ?? 'N') === 'Y';
            if (hasDbPriv || hasGlobalPriv) {
              privileges.push(privName);
            }
          }

          const hasDatabaseAccess = Boolean(dbRow) || privileges.length > 0 || isSuperuser;
          const maxConn = Number(u.max_user_connections ?? 0);

          return {
            username,
            host,
            isActive,
            isProtected: isProtectedSystemAccount('mysql', username, this.conn.rootUsername),
            isSuperuser,
            hasDatabaseAccess,
            privileges,
            preset: inferMysqlPreset(privileges),
            connectionLimit: maxConn > 0 ? maxConn : null,
            validUntil: null,
          };
        });
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao listar os usuários do banco MySQL.');
    }
  }

  async createUser(input: CreateRemoteUserInput): Promise<void> {
    const safeDb = escapeMysqlIdentifier(input.databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const safeHost = assertValidMysqlHost(input.host || '%');
    const resolvedPrivs = resolvePrivileges('mysql', input.preset, input.privileges);

    if (isProtectedSystemAccount('mysql', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido criar ou sobrescrever uma conta reservada do sistema.');
    }

    const userLiteral = escapeMysqlStringLiteral(safeUser);
    const hostLiteral = escapeMysqlStringLiteral(safeHost);
    const passLiteral = escapeMysqlStringLiteral(input.password);

    const connLimitClause =
      input.connectionLimit && input.connectionLimit > 0
        ? ` WITH MAX_USER_CONNECTIONS ${Math.floor(input.connectionLimit)}`
        : '';

    try {
      await this.withConnection(async (client) => {
        await client.query(
          `CREATE USER ${userLiteral}@${hostLiteral} IDENTIFIED BY ${passLiteral}${connLimitClause}`,
        );

        if (resolvedPrivs.length > 0) {
          const privList = resolvedPrivs.join(', ');
          await client.query(
            `GRANT ${privList} ON ${safeDb}.* TO ${userLiteral}@${hostLiteral}`,
          );
        }
        await client.query('FLUSH PRIVILEGES');
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao criar usuário no servidor MySQL.');
    }
  }

  async updateUser(input: UpdateRemoteUserInput): Promise<void> {
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const safeHost = assertValidMysqlHost(input.host || '%');
    const userLiteral = escapeMysqlStringLiteral(safeUser);
    const hostLiteral = escapeMysqlStringLiteral(safeHost);

    try {
      await this.withConnection(async (client) => {
        if (input.newPassword) {
          const passLiteral = escapeMysqlStringLiteral(input.newPassword);
          await client.query(
            `ALTER USER ${userLiteral}@${hostLiteral} IDENTIFIED BY ${passLiteral}`,
          );
        }

        if (input.connectionLimit !== undefined) {
          const limitVal = input.connectionLimit === null ? 0 : Math.max(0, Math.floor(input.connectionLimit));
          await client.query(
            `ALTER USER ${userLiteral}@${hostLiteral} WITH MAX_USER_CONNECTIONS ${limitVal}`,
          );
        }

        await client.query('FLUSH PRIVILEGES');
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao atualizar usuário no servidor MySQL.');
    }
  }

  async setUserStatus(username: string, host: string, active: boolean): Promise<void> {
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const safeHost = assertValidMysqlHost(host || '%');

    if (isProtectedSystemAccount('mysql', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido inativar ou alterar o status da conta administrativa ou de sistema.');
    }

    const userLiteral = escapeMysqlStringLiteral(safeUser);
    const hostLiteral = escapeMysqlStringLiteral(safeHost);
    const clause = active ? 'ACCOUNT UNLOCK' : 'ACCOUNT LOCK';

    try {
      await this.withConnection(async (client) => {
        await client.query(`ALTER USER ${userLiteral}@${hostLiteral} ${clause}`);
        await client.query('FLUSH PRIVILEGES');
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao alterar o status do usuário no servidor MySQL.');
    }
  }

  async deleteUser(username: string, host: string): Promise<void> {
    const safeUser = assertValidIdentifier(username, 'Usuário');
    const safeHost = assertValidMysqlHost(host || '%');

    if (isProtectedSystemAccount('mysql', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido excluir a conta administrativa conectada ou contas internas do MySQL.');
    }

    const userLiteral = escapeMysqlStringLiteral(safeUser);
    const hostLiteral = escapeMysqlStringLiteral(safeHost);

    try {
      await this.withConnection(async (client) => {
        await client.query(`DROP USER ${userLiteral}@${hostLiteral}`);
        await client.query('FLUSH PRIVILEGES');
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao excluir usuário do servidor MySQL.');
    }
  }

  async updateUserPrivileges(input: UpdatePrivilegesInput): Promise<void> {
    const safeDb = escapeMysqlIdentifier(input.databaseName, 'Banco de dados');
    const safeUser = assertValidIdentifier(input.username, 'Usuário');
    const safeHost = assertValidMysqlHost(input.host || '%');
    const resolvedPrivs = resolvePrivileges('mysql', input.preset, input.privileges);

    if (isProtectedSystemAccount('mysql', safeUser, this.conn.rootUsername)) {
      throw new AppError(403, 'PROTECTED_ACCOUNT', 'Não é permitido alterar privilégios da conta administrativa ou de sistema.');
    }

    const userLiteral = escapeMysqlStringLiteral(safeUser);
    const hostLiteral = escapeMysqlStringLiteral(safeHost);

    try {
      await this.withConnection(async (client) => {
        try {
          await client.query(`REVOKE ALL PRIVILEGES ON ${safeDb}.* FROM ${userLiteral}@${hostLiteral}`);
        } catch (revokeErr) {
          const errno =
            typeof revokeErr === 'object' && revokeErr !== null && 'errno' in revokeErr
              ? Number((revokeErr as { errno?: unknown }).errno)
              : 0;
          // 1141: ER_NONEXISTING_GRANT (usuário ainda não possuía grant neste banco)
          if (errno !== 1141) {
            throw revokeErr;
          }
        }

        if (resolvedPrivs.length > 0) {
          await client.query(
            `GRANT ${resolvedPrivs.join(', ')} ON ${safeDb}.* TO ${userLiteral}@${hostLiteral}`,
          );
        }

        await client.query('FLUSH PRIVILEGES');
      });
    } catch (err) {
      throw mapMysqlError(err, 'Erro ao atualizar permissões no servidor MySQL.');
    }
  }
}
