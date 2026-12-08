import type { DatabaseEngine, PrivilegePreset } from '../utils/sql-safety.js';

export type SchemaEnvironment = 'production' | 'staging' | 'development';
export type ConnectionSslMode = 'disabled' | 'prefer' | 'require';
export type ConnectionHealthStatus = 'unknown' | 'online' | 'error';

export interface DbSchemaRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  environment: SchemaEnvironment;
  engine: DatabaseEngine;
  host: string;
  port: number;
  rootUsername: string;
  encryptedPassword: string;
  sslMode: ConnectionSslMode;
  defaultDatabase: string;
  lastTestedAt: string | null;
  lastStatus: ConnectionHealthStatus;
  lastVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DecryptedSchemaConnection {
  id: string;
  name: string;
  engine: DatabaseEngine;
  host: string;
  port: number;
  rootUsername: string;
  rootPassword: string;
  sslMode: ConnectionSslMode;
  defaultDatabase: string;
}

export interface ConnectionTestResult {
  connected: boolean;
  serverVersion: string;
  connectedAs: string;
  latencyMs: number;
}

export interface RemoteDatabaseInfo {
  name: string;
  isSystem: boolean;
  sizeBytes: number | null;
  tableCount: number | null;
  owner: string | null;
}

export interface RemoteDatabaseUser {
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

export interface ServerUserSummary {
  username: string;
  host: string;
  isActive: boolean;
  isProtected: boolean;
  isSuperuser: boolean;
  connectionLimit: number | null;
  validUntil: string | null;
  databases: string[];
}

export interface CreateRemoteUserInput {
  databaseName: string;
  username: string;
  host: string;
  password: string;
  preset: PrivilegePreset;
  privileges: string[];
  connectionLimit?: number | null;
  validUntil?: string | null;
}

export interface UpdateRemoteUserInput {
  databaseName: string;
  username: string;
  host: string;
  newPassword?: string;
  connectionLimit?: number | null;
  validUntil?: string | null;
}

export interface UpdatePrivilegesInput {
  databaseName: string;
  username: string;
  host: string;
  preset: PrivilegePreset;
  privileges: string[];
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  targetLabel: string;
  metadataJson: string;
  status: 'success' | 'failure';
  createdAt: string;
}
