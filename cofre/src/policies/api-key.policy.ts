import type { AuthActor } from '../models/cofre-user.model.js';
import type { VaultApiKeyRecord } from '../models/api-key.model.js';

export function canAccessApiKey(
  actor: AuthActor,
  record: VaultApiKeyRecord | null,
): record is VaultApiKeyRecord {
  return Boolean(record && record.ownerId === actor.userId);
}
