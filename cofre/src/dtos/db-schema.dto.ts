import { z } from 'zod';
import type { AuditLogRecord, DbSchemaRecord } from '../models/db-schema.model.js';

const hostnameRegex = /^[a-zA-Z0-9._:-]{1,253}$/;
const sqlIdentifierRegex = /^[a-zA-Z_][a-zA-Z0-9_$-]{0,62}$/;
const mysqlHostRegex = /^([%]|localhost|[a-zA-Z0-9._:%/-]{1,253})$/;

export const createSchemaInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe um nome para o schema').max(80),
    description: z.string().trim().max(240).optional().default(''),
    environment: z.enum(['production', 'staging', 'development']).default('production'),
    engine: z.enum(['mysql', 'postgres']),
    host: z.string().trim().regex(hostnameRegex, 'Host inválido'),
    port: z.coerce.number().int().min(1).max(65535),
    rootUsername: z.string().trim().min(1, 'Informe o usuário root/admin').max(64),
    rootPassword: z.string().min(1, 'Informe a senha do usuário root/admin').max(256),
    sslMode: z.enum(['disabled', 'prefer', 'require']).default('prefer'),
    defaultDatabase: z.string().trim().max(64).optional().default(''),
  })
  .strict();

export const updateSchemaInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe um nome para o schema').max(80),
    description: z.string().trim().max(240).optional().default(''),
    environment: z.enum(['production', 'staging', 'development']),
    host: z.string().trim().regex(hostnameRegex, 'Host inválido'),
    port: z.coerce.number().int().min(1).max(65535),
    rootUsername: z.string().trim().min(1, 'Informe o usuário root/admin').max(64),
    rootPassword: z.string().min(1).max(256).optional(),
    sslMode: z.enum(['disabled', 'prefer', 'require']),
    defaultDatabase: z.string().trim().max(64).optional().default(''),
  })
  .strict();

export const createDbUserInputSchema = z
  .object({
    username: z
      .string()
      .trim()
      .regex(sqlIdentifierRegex, 'Nome de usuário inválido (use letras, números, _, - ou $)'),
    host: z.string().trim().regex(mysqlHostRegex, 'Host inválido').optional().default('%'),
    password: z.string().min(8, 'A senha do usuário deve ter no mínimo 8 caracteres').max(128),
    preset: z.enum(['readonly', 'readwrite', 'admin', 'custom']).default('readonly'),
    privileges: z.array(z.string().trim().min(1).max(40)).max(30).optional().default([]),
    connectionLimit: z.number().int().min(0).max(10000).nullable().optional(),
    validUntil: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const updateDbUserInputSchema = z
  .object({
    host: z.string().trim().regex(mysqlHostRegex, 'Host inválido').optional().default('%'),
    newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres').max(128).optional(),
    connectionLimit: z.number().int().min(0).max(10000).nullable().optional(),
    validUntil: z.string().trim().max(40).nullable().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.newPassword !== undefined ||
      data.connectionLimit !== undefined ||
      data.validUntil !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

export const toggleDbUserStatusInputSchema = z
  .object({
    host: z.string().trim().regex(mysqlHostRegex, 'Host inválido').optional().default('%'),
    active: z.boolean(),
  })
  .strict();

export const deleteDbUserInputSchema = z
  .object({
    host: z.string().trim().regex(mysqlHostRegex, 'Host inválido').optional().default('%'),
  })
  .strict();

export const updateDbUserPrivilegesInputSchema = z
  .object({
    host: z.string().trim().regex(mysqlHostRegex, 'Host inválido').optional().default('%'),
    preset: z.enum(['readonly', 'readwrite', 'admin', 'custom']),
    privileges: z.array(z.string().trim().min(1).max(40)).max(30).optional().default([]),
  })
  .strict();

export type CreateSchemaInput = z.infer<typeof createSchemaInputSchema>;
export type UpdateSchemaInput = z.infer<typeof updateSchemaInputSchema>;
export type CreateDbUserInput = z.infer<typeof createDbUserInputSchema>;
export type UpdateDbUserInput = z.infer<typeof updateDbUserInputSchema>;
export type ToggleDbUserStatusInput = z.infer<typeof toggleDbUserStatusInputSchema>;
export type DeleteDbUserInput = z.infer<typeof deleteDbUserInputSchema>;
export type UpdateDbUserPrivilegesInput = z.infer<typeof updateDbUserPrivilegesInputSchema>;

export interface SchemaOutputDto {
  id: string;
  name: string;
  description: string;
  environment: 'production' | 'staging' | 'development';
  engine: 'mysql' | 'postgres';
  host: string;
  port: number;
  rootUsername: string;
  sslMode: 'disabled' | 'prefer' | 'require';
  defaultDatabase: string;
  hasStoredPassword: boolean;
  lastTestedAt: string | null;
  lastStatus: 'unknown' | 'online' | 'error';
  lastVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toSchemaOutputDto(record: DbSchemaRecord): SchemaOutputDto {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    environment: record.environment,
    engine: record.engine,
    host: record.host,
    port: record.port,
    rootUsername: record.rootUsername,
    sslMode: record.sslMode,
    defaultDatabase: record.defaultDatabase,
    hasStoredPassword: Boolean(record.encryptedPassword),
    lastTestedAt: record.lastTestedAt,
    lastStatus: record.lastStatus,
    lastVersion: record.lastVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export interface AuditLogOutputDto {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  targetLabel: string;
  metadata: Record<string, unknown>;
  status: 'success' | 'failure';
  createdAt: string;
}

export function toAuditLogDto(record: AuditLogRecord): AuditLogOutputDto {
  let parsedMeta: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(record.metadataJson);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      parsedMeta = raw as Record<string, unknown>;
    }
  } catch {
    parsedMeta = {};
  }

  return {
    id: record.id,
    actorEmail: record.actorEmail,
    action: record.action,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    targetLabel: record.targetLabel,
    metadata: parsedMeta,
    status: record.status,
    createdAt: record.createdAt,
  };
}
