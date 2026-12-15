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
  sharedOwnerEmail?: string,
): credential is VaultCredentialRecord {
  if (!credential || credential.ownerId !== actor.userId) {
    return false;
  }
  if (!credential.isExclusive) {
    return true;
  }
  const actorEmail = actor.email.trim().toLowerCase();
  const creatorEmail = credential.createdByEmail.trim().toLowerCase();
  const generalAdminEmail = sharedOwnerEmail?.trim().toLowerCase() ?? '';
  if (generalAdminEmail && actorEmail === generalAdminEmail) {
    return true;
  }
  return Boolean(creatorEmail && actorEmail === creatorEmail);
}
