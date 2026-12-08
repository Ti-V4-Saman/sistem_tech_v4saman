import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import {
  decryptSecret,
  encryptSecret,
  generateStrongPassword,
  hashPassword,
  verifyPassword,
} from '../../src/utils/crypto.js';
import { redactValue } from '../../src/utils/logger.js';
import { generateTotpIfValidSecret } from '../../src/utils/totp.js';
import {
  assertValidIdentifier,
  assertValidMysqlHost,
  isProtectedSystemAccount,
  resolvePrivileges,
} from '../../src/utils/sql-safety.js';

const TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('Crypto & Redaction Unit Tests', () => {
  it('hashes and verifies passwords using scrypt in constant time', async () => {
    const hash = await hashPassword('SenhaSuperSegura#2026');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('SenhaSuperSegura#2026', hash)).toBe(true);
    expect(await verifyPassword('SenhaErrada#2026', hash)).toBe(false);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const encrypted = encryptSecret('root-pass-ultra-secreta', TEST_KEY);
    expect(encrypted).not.toContain('root-pass-ultra-secreta');
    expect(decryptSecret(encrypted, TEST_KEY)).toBe('root-pass-ultra-secreta');

    const flippedLastByte = encrypted.endsWith('ff') ? '00' : 'ff';
    const tampered = `${encrypted.slice(0, -2)}${flippedLastByte}`;
    expect(() => decryptSecret(tampered, TEST_KEY)).toThrow();
  });

  it('generates strong passwords meeting minimum length and character variety', () => {
    const pwd = generateStrongPassword(24);
    expect(pwd).toHaveLength(24);
    expect(/[a-z]/.test(pwd)).toBe(true);
    expect(/[A-Z]/.test(pwd)).toBe(true);
    expect(/[0-9]/.test(pwd)).toBe(true);
    expect(/[^a-zA-Z0-9]/.test(pwd)).toBe(true);
  });

  it('redacts sensitive fields recursively in structured logs', () => {
    const safe = redactValue({
      action: 'schema.create',
      rootPassword: 'my-root-password',
      nested: {
        authorization: 'Bearer xyz',
        token: 'abc123',
        host: '127.0.0.1',
      },
    }) as Record<string, unknown>;

    expect(safe.rootPassword).toBe('[REDACTED]');
    const nested = safe.nested as Record<string, unknown>;
    expect(nested.authorization).toBe('[REDACTED]');
    expect(nested.token).toBe('[REDACTED]');
    expect(nested.host).toBe('127.0.0.1');
  });

  it('generates RFC 6238 6-digit TOTP codes for Base32 secrets and returns null for free text', () => {
    const totp = generateTotpIfValidSecret('JBSWY3DPEHPK3PXP', 59_000);
    expect(totp).not.toBeNull();
    expect(totp?.code).toMatch(/^\d{6}$/);
    expect(totp?.remainingSeconds).toBeGreaterThanOrEqual(1);
    expect(totp?.remainingSeconds).toBeLessThanOrEqual(30);

    expect(generateTotpIfValidSecret('Backup codes: 1111-2222, 3333-4444')).toBeNull();
  });
});

describe('SQL Safety & Fail-Fast Config Unit Tests', () => {
  it('rejects SQL injection payloads in identifiers and MySQL hosts', () => {
    expect(assertValidIdentifier('app_financeiro', 'Usuário')).toBe('app_financeiro');
    expect(() => assertValidIdentifier("admin'; DROP TABLE users;--", 'Usuário')).toThrow();
    expect(() => assertValidIdentifier('db` ; SELECT 1', 'Banco')).toThrow();
    expect(() => assertValidMysqlHost("localhost' OR '1'='1")).toThrow();
    expect(assertValidMysqlHost('192.168.1.%')).toBe('192.168.1.%');
  });

  it('enforces closed privilege allowlists for MySQL and PostgreSQL', () => {
    expect(resolvePrivileges('mysql', 'readonly')).toEqual(['SELECT', 'SHOW VIEW']);
    expect(resolvePrivileges('postgres', 'readwrite')).toContain('INSERT');
    expect(() =>
      resolvePrivileges('mysql', 'custom', ['SELECT', 'ALL; DROP DATABASE prod']),
    ).toThrow();
  });

  it('protects system and connected root accounts against lock/delete', () => {
    expect(isProtectedSystemAccount('mysql', 'root', 'root')).toBe(true);
    expect(isProtectedSystemAccount('mysql', 'mysql.sys', 'admin_dba')).toBe(true);
    expect(isProtectedSystemAccount('postgres', 'pg_monitor', 'postgres')).toBe(true);
    expect(isProtectedSystemAccount('postgres', 'app_user', 'postgres')).toBe(false);
  });

  it('aborts boot fail-fast when env keys are weak or placeholders in production', () => {
    expect(() =>
      loadConfig({
        APP_ENV: 'production',
        SESSION_SECRET: 'short',
        VAULT_ENCRYPTION_KEY: 'invalid',
      }),
    ).toThrow();

    expect(() =>
      loadConfig({
        APP_ENV: 'production',
        APP_ORIGIN: 'https://cofre.empresa.com',
        SESSION_SECRET: 'REPLACE_WITH_64_HEX_CHARS_RANDOM_SECRET',
        VAULT_ENCRYPTION_KEY: TEST_KEY,
      }),
    ).toThrow();
  });
});
