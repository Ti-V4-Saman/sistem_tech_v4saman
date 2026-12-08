import type { AuthActor } from '../models/cofre-user.model.js';
import type { VaultAppRecord, VaultCredentialRecord } from '../models/vault.model.js';

export function canAccessVaultApp<T extends VaultAppRecord>(
  actor: AuthActor,
  app: T | null,
): app is T {
  return Boolean(app && app.ownerId === actor.userId);
}

export function canAccessVaultCredential(
  actor: AuthActor,
  credential: VaultCredentialRecord | null,
): credential is VaultCredentialRecord {
  return Boolean(credential && credential.ownerId === actor.userId);
}
