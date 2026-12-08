import { z } from 'zod';
import type {
  ApiKeyEnvironment,
  ApiKeyStatus,
  RevealedApiKeySecrets,
  VaultApiKeyRecord,
} from '../models/api-key.model.js';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL muito longa')
  .refine((val) => val === '' || isSafeHttpUrl(val), 'URL inválida. Use https:// ou http://')
  .optional()
  .default('');

const envVarRegex = /^[A-Z0-9_]*$/;

export const createApiKeyInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome da chave / projeto').max(100),
    provider: z.string().trim().min(2, 'Informe o provedor (ex.: OpenAI, Anthropic)').max(80),
    environment: z.enum(['production', 'staging', 'development']).default('production'),
    status: z.enum(['active', 'inactive', 'revoked']).default('active'),
    envVarName: z
      .string()
      .trim()
      .max(80)
      .transform((v) => v.toUpperCase())
      .refine((v) => envVarRegex.test(v), 'Nome de variável .env inválido (use apenas A-Z, 0-9 e _)')
      .optional()
      .default(''),
    consoleUrl: optionalHttpUrlSchema,
    orgOrProjectId: z.string().trim().max(140).optional().default(''),
    apiKey: z.string().trim().min(4, 'Informe a chave de API').max(2048),
    notes: z.string().max(4000).optional().default(''),
    expiresAt: z.string().trim().max(40).nullable().optional().default(null),
    isFavorite: z.boolean().optional().default(false),
  })
  .strict();

export const updateApiKeyInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome da chave / projeto').max(100),
    provider: z.string().trim().min(2, 'Informe o provedor').max(80),
    environment: z.enum(['production', 'staging', 'development']),
    status: z.enum(['active', 'inactive', 'revoked']),
    envVarName: z
      .string()
      .trim()
      .max(80)
      .transform((v) => v.toUpperCase())
      .refine((v) => envVarRegex.test(v), 'Nome de variável .env inválido (use apenas A-Z, 0-9 e _)')
      .optional()
      .default(''),
    consoleUrl: optionalHttpUrlSchema,
    orgOrProjectId: z.string().trim().max(140).optional().default(''),
    apiKey: z.string().trim().min(4).max(2048).optional(),
    notes: z.string().max(4000).optional(),
    expiresAt: z.string().trim().max(40).nullable().optional().default(null),
    isFavorite: z.boolean(),
  })
  .strict();

export type CreateApiKeyInput = z.infer<typeof createApiKeyInputSchema>;
export type UpdateApiKeyInput = z.infer<typeof updateApiKeyInputSchema>;

export interface ApiKeySummaryOutputDto {
  id: string;
  name: string;
  provider: string;
  environment: ApiKeyEnvironment;
  status: ApiKeyStatus;
  envVarName: string;
  consoleUrl: string;
  orgOrProjectId: string;
  keyPreview: string;
  hasNotes: boolean;
  expiresAt: string | null;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RevealedApiKeyOutputDto {
  apiKeyId: string;
  apiKey: string;
  notes: string;
}

export function buildMaskedKeyPreview(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length < 14) {
    return '••••••••••••';
  }
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export function toApiKeySummaryDto(record: VaultApiKeyRecord): ApiKeySummaryOutputDto {
  return {
    id: record.id,
    name: record.name,
    provider: record.provider,
    environment: record.environment,
    status: record.status,
    envVarName: record.envVarName,
    consoleUrl: record.consoleUrl,
    orgOrProjectId: record.orgOrProjectId,
    keyPreview: record.keyPreview,
    hasNotes: Boolean(record.encryptedNotes),
    expiresAt: record.expiresAt,
    isFavorite: record.isFavorite,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toRevealedApiKeyDto(secrets: RevealedApiKeySecrets): RevealedApiKeyOutputDto {
  return {
    apiKeyId: secrets.apiKeyId,
    apiKey: secrets.apiKey,
    notes: secrets.notes,
  };
}
