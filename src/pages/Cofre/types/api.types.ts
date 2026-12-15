export type DatabaseEngine = 'mysql' | 'postgres';
export type SchemaEnvironment = 'production' | 'staging' | 'development';
export type ConnectionSslMode = 'disabled' | 'prefer' | 'require';
export type PrivilegePreset = 'readonly' | 'readwrite' | 'admin' | 'custom';

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
  csrfToken?: string;
}

export interface SchemaDto {
  id: string;
  name: string;
  description: string;
  environment: SchemaEnvironment;
  engine: DatabaseEngine;
  host: string;
  port: number;
  rootUsername: string;
  sslMode: ConnectionSslMode;
  defaultDatabase: string;
  hasStoredPassword: boolean;
  lastTestedAt: string | null;
  lastStatus: 'unknown' | 'online' | 'error';
  lastVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionTestDto {
  connected: boolean;
  serverVersion: string;
  connectedAs: string;
  latencyMs: number;
}

export interface RemoteDatabaseDto {
  name: string;
  isSystem: boolean;
  sizeBytes: number | null;
  tableCount: number | null;
  owner: string | null;
}

export interface RemoteDbUserDto {
  username: string;
  host: string;
  isActive: boolean;
  isProtected: boolean;
  isSuperuser: boolean;
  hasDatabaseAccess: boolean;
  privileges: string[];
  preset: PrivilegePreset | 'none';
  connectionLimit: number | null;
  validUntil: string | null;
}

export interface ServerUserSummaryDto {
  username: string;
  host: string;
  isActive: boolean;
  isProtected: boolean;
  isSuperuser: boolean;
  connectionLimit: number | null;
  validUntil: string | null;
  databases: string[];
}

export interface PrivilegeMetadataDto {
  mysql: string[];
  postgres: string[];
}

export interface AuditLogDto {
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

export type VaultCategory =
  | 'infra'
  | 'finance'
  | 'erp_saas'
  | 'email'
  | 'dev'
  | 'social'
  | 'other';

export type TwoFactorType =
  | 'authenticator_app'
  | 'sms'
  | 'email'
  | 'hardware_key'
  | 'recovery_codes'
  | 'other';

export interface VaultAppDto {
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

export type ApiKeyEnvironment = 'production' | 'staging' | 'development';
export type ApiKeyStatus = 'active' | 'inactive' | 'revoked';

export interface ApiKeySummaryDto {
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

export interface RevealedApiKeyDto {
  apiKeyId: string;
  apiKey: string;
  notes: string;
}
