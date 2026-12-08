import { AppError } from './errors.js';

export type DatabaseEngine = 'mysql' | 'postgres';
export type PrivilegePreset = 'readonly' | 'readwrite' | 'admin' | 'custom';

const IDENTIFIER_REGEX = /^[a-zA-Z_][a-zA-Z0-9_$-]{0,62}$/;
const MYSQL_HOST_REGEX = /^([%]|localhost|[a-zA-Z0-9._:%/-]{1,253})$/;

export const MYSQL_ALLOWED_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'DROP',
  'ALTER',
  'INDEX',
  'REFERENCES',
  'CREATE TEMPORARY TABLES',
  'LOCK TABLES',
  'EXECUTE',
  'CREATE VIEW',
  'SHOW VIEW',
  'CREATE ROUTINE',
  'ALTER ROUTINE',
  'EVENT',
  'TRIGGER',
] as const;

export type MysqlPrivilege = (typeof MYSQL_ALLOWED_PRIVILEGES)[number];

export const PG_ALLOWED_PRIVILEGES = [
  'CONNECT',
  'USAGE',
  'CREATE',
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
] as const;

export type PgPrivilege = (typeof PG_ALLOWED_PRIVILEGES)[number];

export const ALL_ALLOWED_PRIVILEGES = new Set<string>([
  ...MYSQL_ALLOWED_PRIVILEGES,
  ...PG_ALLOWED_PRIVILEGES,
]);

export const MYSQL_SYSTEM_DATABASES = new Set([
  'information_schema',
  'mysql',
  'performance_schema',
  'sys',
]);

export const PG_SYSTEM_DATABASES = new Set(['postgres', 'template0', 'template1']);

const MYSQL_SYSTEM_USERS = new Set([
  'mysql.sys',
  'mysql.session',
  'mysql.infoschema',
  'mariadb.sys',
  'debian-sys-maint',
]);

export function assertValidIdentifier(value: string, label: string): string {
  const trimmed = value.trim();
  if (!IDENTIFIER_REGEX.test(trimmed)) {
    throw new AppError(
      400,
      'INVALID_SQL_IDENTIFIER',
      `${label} inválido. Use apenas letras, números, _, - ou $, começando por letra ou _.`,
    );
  }
  return trimmed;
}

export function assertValidMysqlHost(host: string): string {
  const trimmed = host.trim();
  if (
    !MYSQL_HOST_REGEX.test(trimmed) ||
    trimmed.includes("'") ||
    trimmed.includes('"') ||
    trimmed.includes('`') ||
    trimmed.includes(';') ||
    trimmed.includes('\\') ||
    trimmed.includes('--') ||
    trimmed.includes('/*')
  ) {
    throw new AppError(
      400,
      'INVALID_MYSQL_HOST',
      'Host MySQL inválido. Use "%", "localhost", IP ou hostname válido.',
    );
  }
  return trimmed;
}

export function escapeMysqlIdentifier(identifier: string, label = 'Identificador'): string {
  const safe = assertValidIdentifier(identifier, label);
  return `\`${safe}\``;
}

export function escapePgIdentifier(identifier: string, label = 'Identificador'): string {
  const safe = assertValidIdentifier(identifier, label);
  return `"${safe}"`;
}

export function escapePgStringLiteral(value: string): string {
  if (value.includes('\0')) {
    throw new AppError(400, 'INVALID_INPUT', 'Valor contém caractere nulo não permitido.');
  }
  return `'${value.replace(/'/g, "''")}'`;
}

export function escapeMysqlStringLiteral(value: string): string {
  if (value.includes('\0')) {
    throw new AppError(400, 'INVALID_INPUT', 'Valor contém caractere nulo não permitido.');
  }
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

export function resolvePrivileges(
  engine: DatabaseEngine,
  preset: PrivilegePreset,
  customPrivileges: string[] = [],
): string[] {
  if (engine === 'mysql') {
    if (preset === 'readonly') {
      return ['SELECT', 'SHOW VIEW'];
    }
    if (preset === 'readwrite') {
      return ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'EXECUTE', 'SHOW VIEW', 'CREATE TEMPORARY TABLES'];
    }
    if (preset === 'admin') {
      return [...MYSQL_ALLOWED_PRIVILEGES];
    }
    const allowed = new Set<string>(MYSQL_ALLOWED_PRIVILEGES);
    const normalized = Array.from(new Set(customPrivileges.map((p) => p.trim().toUpperCase())));
    for (const priv of normalized) {
      if (!allowed.has(priv)) {
        throw new AppError(400, 'INVALID_PRIVILEGE', `Privilégio MySQL não permitido: ${priv}`);
      }
    }
    return normalized;
  }

  if (preset === 'readonly') {
    return ['CONNECT', 'USAGE', 'SELECT'];
  }
  if (preset === 'readwrite') {
    return ['CONNECT', 'USAGE', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  }
  if (preset === 'admin') {
    return [...PG_ALLOWED_PRIVILEGES];
  }
  const allowed = new Set<string>(PG_ALLOWED_PRIVILEGES);
  const normalized = Array.from(new Set(customPrivileges.map((p) => p.trim().toUpperCase())));
  for (const priv of normalized) {
    if (!allowed.has(priv)) {
      throw new AppError(400, 'INVALID_PRIVILEGE', `Privilégio PostgreSQL não permitido: ${priv}`);
    }
  }
  return normalized;
}

export function isProtectedSystemAccount(
  engine: DatabaseEngine,
  username: string,
  connectedAdminUser: string,
): boolean {
  const lowerUser = username.trim().toLowerCase();
  const lowerAdmin = connectedAdminUser.trim().toLowerCase();
  if (lowerUser === lowerAdmin) {
    return true;
  }
  if (engine === 'mysql') {
    return MYSQL_SYSTEM_USERS.has(lowerUser) || lowerUser === 'root';
  }
  return lowerUser === 'postgres' || lowerUser.startsWith('pg_');
}

export function isSystemDatabase(engine: DatabaseEngine, databaseName: string): boolean {
  const lower = databaseName.trim().toLowerCase();
  if (engine === 'mysql') {
    return MYSQL_SYSTEM_DATABASES.has(lower);
  }
  return PG_SYSTEM_DATABASES.has(lower);
}
