import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_HOST: z.string().min(1).default('127.0.0.1'),
  // Quando definido, o Cofre opera como MÓDULO do TechOps: a identidade vem do gateway
  // (login único) e o login/cadastro próprio fica desativado.
  GATEWAY_SHARED_SECRET: z
    .string()
    .min(32, 'GATEWAY_SHARED_SECRET deve ter pelo menos 32 caracteres')
    .optional(),
  // Quando definido em modo gateway, todos os super-admins compartilham o cofre desse owner,
  // mantendo o e-mail real de cada operador registrado na auditoria.
  SHARED_VAULT_OWNER_EMAIL: z.string().trim().email().optional(),
  APP_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  COFRE_DB_PATH: z.string().min(1).default('./data/cofre.db'),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET deve ter pelo menos 32 caracteres'),
  VAULT_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'VAULT_ENCRYPTION_KEY deve conter exatamente 64 caracteres hexadecimais (32 bytes)'),
  ALLOW_PRIVATE_DB_HOSTS: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof envSchema> & {
  allowedOrigins: string[];
};

const FORBIDDEN_PLACEHOLDERS = ['REPLACE_WITH', 'CHANGE_ME', 'example', 'changeme', 'secret123'];

function loadLocalEnvFileIfPresent(): void {
  if (process.env.APP_ENV === 'test' || process.env.VITEST === 'true') {
    return;
  }
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const sepIndex = line.indexOf('=');
    if (sepIndex <= 0) {
      continue;
    }
    const key = line.slice(0, sepIndex).trim();
    const rawValue = line.slice(sepIndex + 1).trim();
    const unquoted =
      (rawValue.startsWith('"') && rawValue.endsWith('"')) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'"))
        ? rawValue.slice(1, -1)
        : rawValue;
    if (process.env[key] === undefined) {
      process.env[key] = unquoted;
    }
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  if (source === process.env) {
    loadLocalEnvFileIfPresent();
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const invalidFields = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Configuração de ambiente inválida (fail-fast): ${invalidFields.join('; ')}`);
  }

  const data = parsed.data;
  if (data.APP_ENV === 'production') {
    for (const placeholder of FORBIDDEN_PLACEHOLDERS) {
      if (
        data.SESSION_SECRET.toLowerCase().includes(placeholder.toLowerCase()) ||
        data.VAULT_ENCRYPTION_KEY.toLowerCase().includes(placeholder.toLowerCase())
      ) {
        throw new Error('Configuração de ambiente inválida: segredos de produção não podem conter placeholders.');
      }
    }
  }

  const allowedOrigins = data.APP_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => {
      try {
        const u = new URL(origin);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    });

  if (allowedOrigins.length === 0) {
    throw new Error('Configuração de ambiente inválida: APP_ORIGIN deve conter ao menos uma URL HTTP(S) válida.');
  }

  return {
    ...data,
    allowedOrigins,
  };
}
