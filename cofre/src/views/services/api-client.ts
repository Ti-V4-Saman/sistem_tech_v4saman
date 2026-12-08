import type {
  ApiKeyEnvironment,
  ApiKeyStatus,
  ApiKeySummaryDto,
  AuditLogDto,
  AuthUserDto,
  ConnectionSslMode,
  ConnectionTestDto,
  DatabaseEngine,
  PrivilegeMetadataDto,
  PrivilegePreset,
  RemoteDatabaseDto,
  RemoteDbUserDto,
  RevealedApiKeyDto,
  RevealedCredentialDto,
  SchemaDto,
  SchemaEnvironment,
  ServerUserSummaryDto,
  TwoFactorType,
  VaultAppDto,
  VaultCategory,
  VaultCredentialSummaryDto,
} from '../types/api.types';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, details?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let inMemoryCsrfToken = '';

export function setCsrfToken(token: string): void {
  inMemoryCsrfToken = token;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method ?? 'GET').toUpperCase();

  if (init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (method !== 'GET' && method !== 'HEAD' && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Sem conexão com o servidor do Cofre. Verifique se a API está ativa.');
  }

  const json = (await response.json().catch(() => null)) as
    | { data?: T; error?: { code?: string; message?: string; details?: Record<string, string[]> } }
    | null;

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      json?.error?.code ?? 'REQUEST_FAILED',
      json?.error?.message ?? 'Não foi possível concluir a operação.',
      json?.error?.details,
    );
  }

  return json?.data as T;
}

export const apiClient = {
  // Auth
  getAuthStatus: () => request<{ needsSetup: boolean }>('/api/v1/auth/status'),

  setupAdmin: async (payload: { name: string; email: string; password: string }) => {
    const res = await request<{ user: AuthUserDto; csrfToken: string }>('/api/v1/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setCsrfToken(res.csrfToken);
    return res.user;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await request<{ user: AuthUserDto; csrfToken: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setCsrfToken(res.csrfToken);
    return res.user;
  },

  me: async () => {
    const res = await request<{ user: AuthUserDto }>('/api/v1/auth/me');
    if (res.user.csrfToken) {
      setCsrfToken(res.user.csrfToken);
    }
    return res.user;
  },

  logout: async () => {
    await request<{ loggedOut: boolean }>('/api/v1/auth/logout', { method: 'POST' });
    setCsrfToken('');
  },

  // Metadados & Utilitários
  getPrivilegeMetadata: () => request<PrivilegeMetadataDto>('/api/v1/db/metadata/privileges'),
  generatePassword: (length = 22) =>
    request<{ password: string }>(`/api/v1/db/utils/generate-password?length=${encodeURIComponent(length)}`),
  listAuditLogs: (limit = 50) =>
    request<AuditLogDto[]>(`/api/v1/db/audit-logs?limit=${encodeURIComponent(limit)}`),

  // Schemas (Conexões MySQL / PostgreSQL)
  listSchemas: () => request<SchemaDto[]>('/api/v1/db/schemas'),

  createSchema: (payload: {
    name: string;
    description: string;
    environment: SchemaEnvironment;
    engine: DatabaseEngine;
    host: string;
    port: number;
    rootUsername: string;
    rootPassword: string;
    sslMode: ConnectionSslMode;
    defaultDatabase: string;
  }) =>
    request<SchemaDto>('/api/v1/db/schemas', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSchema: (
    schemaId: string,
    payload: {
      name: string;
      description: string;
      environment: SchemaEnvironment;
      host: string;
      port: number;
      rootUsername: string;
      rootPassword?: string;
      sslMode: ConnectionSslMode;
      defaultDatabase: string;
    },
  ) =>
    request<SchemaDto>(`/api/v1/db/schemas/${encodeURIComponent(schemaId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSchema: (schemaId: string) =>
    request<{ deleted: boolean }>(`/api/v1/db/schemas/${encodeURIComponent(schemaId)}`, {
      method: 'DELETE',
    }),

  testSchemaConnection: (schemaId: string) =>
    request<ConnectionTestDto>(`/api/v1/db/schemas/${encodeURIComponent(schemaId)}/test`, {
      method: 'POST',
    }),

  // Bancos e Usuários dentro do Schema
  listDatabases: (schemaId: string) =>
    request<RemoteDatabaseDto[]>(`/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases`),

  listServerUsers: (schemaId: string) =>
    request<ServerUserSummaryDto[]>(`/api/v1/db/schemas/${encodeURIComponent(schemaId)}/users`),

  // Usuários & Permissões dentro do Banco
  listDatabaseUsers: (schemaId: string, databaseName: string) =>
    request<RemoteDbUserDto[]>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users`,
    ),

  createDatabaseUser: (
    schemaId: string,
    databaseName: string,
    payload: {
      username: string;
      host: string;
      password: string;
      preset: PrivilegePreset;
      privileges: string[];
      connectionLimit?: number | null;
      validUntil?: string | null;
    },
  ) =>
    request<{ created: boolean }>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  updateDatabaseUser: (
    schemaId: string,
    databaseName: string,
    username: string,
    payload: {
      host: string;
      newPassword?: string;
      connectionLimit?: number | null;
      validUntil?: string | null;
    },
  ) =>
    request<{ updated: boolean }>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users/${encodeURIComponent(username)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  toggleDatabaseUserStatus: (
    schemaId: string,
    databaseName: string,
    username: string,
    payload: { host: string; active: boolean },
  ) =>
    request<{ active: boolean }>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users/${encodeURIComponent(username)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),

  updateDatabaseUserPrivileges: (
    schemaId: string,
    databaseName: string,
    username: string,
    payload: { host: string; preset: PrivilegePreset; privileges: string[] },
  ) =>
    request<{ updated: boolean }>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users/${encodeURIComponent(username)}/privileges`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  deleteDatabaseUser: (
    schemaId: string,
    databaseName: string,
    username: string,
    payload: { host: string },
  ) =>
    request<{ deleted: boolean }>(
      `/api/v1/db/schemas/${encodeURIComponent(schemaId)}/databases/${encodeURIComponent(databaseName)}/users/${encodeURIComponent(username)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  // Cofre de Senhas de Aplicativos
  listVaultApps: () => request<VaultAppDto[]>('/api/v1/vault/apps'),

  createVaultApp: (payload: {
    name: string;
    url: string;
    category: VaultCategory;
    description: string;
    isFavorite: boolean;
  }) =>
    request<VaultAppDto>('/api/v1/vault/apps', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVaultApp: (
    appId: string,
    payload: {
      name: string;
      url: string;
      category: VaultCategory;
      description: string;
      isFavorite: boolean;
    },
  ) =>
    request<VaultAppDto>(`/api/v1/vault/apps/${encodeURIComponent(appId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteVaultApp: (appId: string) =>
    request<{ deleted: boolean }>(`/api/v1/vault/apps/${encodeURIComponent(appId)}`, {
      method: 'DELETE',
    }),

  listVaultCredentials: (appId: string) =>
    request<VaultCredentialSummaryDto[]>(
      `/api/v1/vault/apps/${encodeURIComponent(appId)}/credentials`,
    ),

  createVaultCredential: (
    appId: string,
    payload: {
      label: string;
      url: string;
      login: string;
      password: string;
      notes: string;
      hasTwoFactor: boolean;
      twoFactorType: TwoFactorType | null;
      twoFactorLocation: string;
      twoFactorSecret: string;
    },
  ) =>
    request<VaultCredentialSummaryDto>(
      `/api/v1/vault/apps/${encodeURIComponent(appId)}/credentials`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  updateVaultCredential: (
    credentialId: string,
    payload: {
      label: string;
      url: string;
      login: string;
      password?: string;
      notes?: string;
      hasTwoFactor: boolean;
      twoFactorType: TwoFactorType | null;
      twoFactorLocation: string;
      twoFactorSecret?: string;
    },
  ) =>
    request<VaultCredentialSummaryDto>(
      `/api/v1/vault/credentials/${encodeURIComponent(credentialId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  deleteVaultCredential: (credentialId: string) =>
    request<{ deleted: boolean }>(
      `/api/v1/vault/credentials/${encodeURIComponent(credentialId)}`,
      {
        method: 'DELETE',
      },
    ),

  revealVaultCredential: (credentialId: string) =>
    request<RevealedCredentialDto>(
      `/api/v1/vault/credentials/${encodeURIComponent(credentialId)}/reveal`,
      {
        method: 'POST',
      },
    ),

  // Chaves de API (OpenAI, Anthropic, Stripe, etc.)
  listApiKeys: () => request<ApiKeySummaryDto[]>('/api/v1/api-keys'),

  createApiKey: (payload: {
    name: string;
    provider: string;
    environment: ApiKeyEnvironment;
    status: ApiKeyStatus;
    envVarName: string;
    consoleUrl: string;
    orgOrProjectId: string;
    apiKey: string;
    notes: string;
    expiresAt: string | null;
    isFavorite: boolean;
  }) =>
    request<ApiKeySummaryDto>('/api/v1/api-keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateApiKey: (
    apiKeyId: string,
    payload: {
      name: string;
      provider: string;
      environment: ApiKeyEnvironment;
      status: ApiKeyStatus;
      envVarName: string;
      consoleUrl: string;
      orgOrProjectId: string;
      apiKey?: string;
      notes?: string;
      expiresAt: string | null;
      isFavorite: boolean;
    },
  ) =>
    request<ApiKeySummaryDto>(`/api/v1/api-keys/${encodeURIComponent(apiKeyId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteApiKey: (apiKeyId: string) =>
    request<{ deleted: boolean }>(`/api/v1/api-keys/${encodeURIComponent(apiKeyId)}`, {
      method: 'DELETE',
    }),

  revealApiKey: (apiKeyId: string) =>
    request<RevealedApiKeyDto>(`/api/v1/api-keys/${encodeURIComponent(apiKeyId)}/reveal`, {
      method: 'POST',
    }),
};
