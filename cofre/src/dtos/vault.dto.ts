import { z } from 'zod';
import type {
  RevealedCredentialSecrets,
  TwoFactorType,
  VaultAppWithCount,
  VaultCategory,
  VaultCredentialRecord,
} from '../models/vault.model.js';

const VAULT_CATEGORIES = [
  'infra',
  'finance',
  'erp_saas',
  'email',
  'dev',
  'social',
  'other',
] as const;

const TWO_FACTOR_TYPES = [
  'authenticator_app',
  'sms',
  'email',
  'hardware_key',
  'recovery_codes',
  'other',
] as const;

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const requiredHttpUrlSchema = z
  .string()
  .trim()
  .min(1, 'Informe a URL do aplicativo')
  .max(500, 'URL muito longa')
  .refine(isSafeHttpUrl, 'URL inválida. Use um endereço completo começando com https:// ou http://');

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL muito longa')
  .refine((val) => val === '' || isSafeHttpUrl(val), 'URL inválida. Use https:// ou http://')
  .optional()
  .default('');

export const createVaultAppInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do aplicativo').max(100),
    url: requiredHttpUrlSchema,
    category: z.enum(VAULT_CATEGORIES).default('other'),
    description: z.string().trim().max(280).optional().default(''),
    isFavorite: z.boolean().optional().default(false),
  })
  .strict();

export const updateVaultAppInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do aplicativo').max(100),
    url: requiredHttpUrlSchema,
    category: z.enum(VAULT_CATEGORIES),
    description: z.string().trim().max(280).optional().default(''),
    isFavorite: z.boolean(),
  })
  .strict();

const baseCredentialObject = z
  .object({
    label: z.string().trim().max(100).optional().default(''),
    url: optionalHttpUrlSchema,
    login: z.string().trim().min(1, 'Informe o login / usuário / e-mail').max(200),
    password: z.string().min(1, 'Informe a senha').max(512),
    notes: z.string().max(4000).optional().default(''),
    hasTwoFactor: z.boolean().default(false),
    twoFactorType: z.enum(TWO_FACTOR_TYPES).nullable().optional().default(null),
    twoFactorLocation: z.string().trim().max(240).optional().default(''),
    twoFactorSecret: z.string().trim().max(2000).optional().default(''),
    isExclusive: z.boolean().optional().default(false),
  })
  .strict();

export const createVaultCredentialInputSchema = baseCredentialObject.superRefine((data, ctx) => {
  if (data.hasTwoFactor && data.twoFactorLocation.trim().length < 2) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['twoFactorLocation'],
      message: 'Informe onde está localizado o código de verificação / 2FA.',
    });
  }
});

export const updateVaultCredentialInputSchema = z
  .object({
    label: z.string().trim().max(100).optional().default(''),
    url: optionalHttpUrlSchema,
    login: z.string().trim().min(1, 'Informe o login / usuário / e-mail').max(200),
    password: z.string().min(1).max(512).optional(),
    notes: z.string().max(4000).optional(),
    hasTwoFactor: z.boolean(),
    twoFactorType: z.enum(TWO_FACTOR_TYPES).nullable().optional().default(null),
    twoFactorLocation: z.string().trim().max(240).optional().default(''),
    twoFactorSecret: z.string().trim().max(2000).optional(),
    isExclusive: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.hasTwoFactor && data.twoFactorLocation.trim().length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['twoFactorLocation'],
        message: 'Informe onde está localizado o código de verificação / 2FA.',
      });
    }
  });

export type CreateVaultAppInput = z.infer<typeof createVaultAppInputSchema>;
export type UpdateVaultAppInput = z.infer<typeof updateVaultAppInputSchema>;
export type CreateVaultCredentialInput = z.infer<typeof createVaultCredentialInputSchema>;
export type UpdateVaultCredentialInput = z.infer<typeof updateVaultCredentialInputSchema>;

export interface VaultAppOutputDto {
  id: string;
  name: string;
  url: string;
  category: VaultCategory;
  description: string;
  isFavorite: boolean;
  credentialCount: number;
  twoFactorCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface VaultCredentialSummaryDto {
  id: string;
  appId: string;
  label: string;
  url: string;
  login: string;
  hasPassword: boolean;
  hasNotes: boolean;
  hasTwoFactor: boolean;
  twoFactorType: TwoFactorType | null;
  twoFactorLocation: string;
  hasTwoFactorSecret: boolean;
  isExclusive: boolean;
  createdByEmail: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface RevealedCredentialDto {
  credentialId: string;
  password: string;
  notes: string;
  twoFactorSecret: string;
  totpCode: string | null;
  totpRemainingSeconds: number | null;
}

export function toVaultAppDto(record: VaultAppWithCount): VaultAppOutputDto {
  return {
    id: record.id,
    name: record.name,
    url: record.url,
    category: record.category,
    description: record.description,
    isFavorite: record.isFavorite,
    credentialCount: record.credentialCount,
    twoFactorCount: record.twoFactorCount,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toVaultCredentialSummaryDto(
  record: VaultCredentialRecord,
): VaultCredentialSummaryDto {
  return {
    id: record.id,
    appId: record.appId,
    label: record.label,
    url: record.url,
    login: record.login,
    hasPassword: Boolean(record.encryptedPassword),
    hasNotes: Boolean(record.encryptedNotes),
    hasTwoFactor: record.hasTwoFactor,
    twoFactorType: record.hasTwoFactor ? record.twoFactorType : null,
    twoFactorLocation: record.hasTwoFactor ? record.twoFactorLocation : '',
    hasTwoFactorSecret: record.hasTwoFactor && Boolean(record.encryptedTwoFactorSecret),
    isExclusive: Boolean(record.isExclusive),
    createdByEmail: record.createdByEmail || '',
    createdByName: record.createdByName || '',
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toRevealedCredentialDto(secrets: RevealedCredentialSecrets): RevealedCredentialDto {
  return {
    credentialId: secrets.credentialId,
    password: secrets.password,
    notes: secrets.notes,
    twoFactorSecret: secrets.twoFactorSecret,
    totpCode: secrets.totpCode,
    totpRemainingSeconds: secrets.totpRemainingSeconds,
  };
}
