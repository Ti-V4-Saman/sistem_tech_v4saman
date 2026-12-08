import type { AuthActor } from '../models/cofre-user.model.js';
import type { DbSchemaRecord } from '../models/db-schema.model.js';

export function canAccessSchema(actor: AuthActor, schema: DbSchemaRecord | null): schema is DbSchemaRecord {
  if (!schema) {
    return false;
  }
  return schema.ownerId === actor.userId;
}

export function canManageSchema(actor: AuthActor, schema: DbSchemaRecord | null): schema is DbSchemaRecord {
  return canAccessSchema(actor, schema);
}
