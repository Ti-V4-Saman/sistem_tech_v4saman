export type ApiKeyEnvironment = 'production' | 'staging' | 'development';
export type ApiKeyStatus = 'active' | 'inactive' | 'revoked';

export interface VaultApiKeyRecord {
  id: string;
  ownerId: string;
  name: string;
  provider: string;
  environment: ApiKeyEnvironment;
  status: ApiKeyStatus;
  envVarName: string;
  consoleUrl: string;
  orgOrProjectId: string;
  keyPreview: string;
  encryptedApiKey: string;
  encryptedNotes: string;
  expiresAt: string | null;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RevealedApiKeySecrets {
  apiKeyId: string;
  apiKey: string;
  notes: string;
}
