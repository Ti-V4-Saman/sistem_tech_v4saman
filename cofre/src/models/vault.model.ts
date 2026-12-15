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

export interface VaultAppRecord {
  id: string;
  ownerId: string;
  name: string;
  url: string;
  category: VaultCategory;
  description: string;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VaultAppWithCount extends VaultAppRecord {
  credentialCount: number;
  twoFactorCount: number;
}

export interface VaultCredentialRecord {
  id: string;
  appId: string;
  ownerId: string;
  label: string;
  url: string;
  login: string;
  encryptedPassword: string;
  encryptedNotes: string;
  hasTwoFactor: boolean;
  twoFactorType: TwoFactorType | null;
  twoFactorLocation: string;
  encryptedTwoFactorSecret: string;
  isExclusive: boolean;
  createdByEmail: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface RevealedCredentialSecrets {
  credentialId: string;
  password: string;
  notes: string;
  twoFactorSecret: string;
  totpCode: string | null;
  totpRemainingSeconds: number | null;
}
