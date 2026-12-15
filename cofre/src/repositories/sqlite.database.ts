import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createSqliteDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    const resolved = path.resolve(process.cwd(), dbPath);
    const dir = path.dirname(resolved);
    fs.mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(resolved);
    initializeSchema(db);
    return db;
  }

  const db = new DatabaseSync(':memory:');
  initializeSchema(db);
  return db;
}

function initializeSchema(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS cofre_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cofre_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES cofre_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cofre_sessions_token_hash ON cofre_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_cofre_sessions_user_id ON cofre_sessions(user_id);

    CREATE TABLE IF NOT EXISTS db_schemas (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      environment TEXT NOT NULL CHECK (environment IN ('production', 'staging', 'development')),
      engine TEXT NOT NULL CHECK (engine IN ('mysql', 'postgres')),
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      root_username TEXT NOT NULL,
      encrypted_password TEXT NOT NULL,
      ssl_mode TEXT NOT NULL CHECK (ssl_mode IN ('disabled', 'prefer', 'require')),
      default_database TEXT NOT NULL DEFAULT '',
      last_tested_at TEXT,
      last_status TEXT NOT NULL DEFAULT 'unknown' CHECK (last_status IN ('unknown', 'online', 'error')),
      last_version TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES cofre_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_db_schemas_owner_id ON db_schemas(owner_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      target_label TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL CHECK (status IN ('success', 'failure')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS vault_apps (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('infra', 'finance', 'erp_saas', 'email', 'dev', 'social', 'other')),
      description TEXT NOT NULL DEFAULT '',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES cofre_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_vault_apps_owner_id ON vault_apps(owner_id);

    CREATE TABLE IF NOT EXISTS vault_credentials (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      login TEXT NOT NULL,
      encrypted_password TEXT NOT NULL,
      encrypted_notes TEXT NOT NULL DEFAULT '',
      has_two_factor INTEGER NOT NULL DEFAULT 0,
      two_factor_type TEXT CHECK (two_factor_type IS NULL OR two_factor_type IN ('authenticator_app', 'sms', 'email', 'hardware_key', 'recovery_codes', 'other')),
      two_factor_location TEXT NOT NULL DEFAULT '',
      encrypted_two_factor_secret TEXT NOT NULL DEFAULT '',
      is_exclusive INTEGER NOT NULL DEFAULT 0,
      created_by_email TEXT NOT NULL DEFAULT '',
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (app_id) REFERENCES vault_apps(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES cofre_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_vault_credentials_app_id ON vault_credentials(app_id);
    CREATE INDEX IF NOT EXISTS idx_vault_credentials_owner_id ON vault_credentials(owner_id);

    CREATE TABLE IF NOT EXISTS vault_api_keys (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'staging', 'development')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'revoked')),
      env_var_name TEXT NOT NULL DEFAULT '',
      console_url TEXT NOT NULL DEFAULT '',
      org_or_project_id TEXT NOT NULL DEFAULT '',
      key_preview TEXT NOT NULL DEFAULT '••••••••',
      encrypted_api_key TEXT NOT NULL,
      encrypted_notes TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES cofre_users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_vault_api_keys_owner_id ON vault_api_keys(owner_id);
  `);

  // Migração idempotente para bancos cofre.db já existentes
  const credCols = db
    .prepare('PRAGMA table_info(vault_credentials)')
    .all() as Array<{ name: string }>;
  const existingCols = new Set(credCols.map((col) => col.name));

  if (!existingCols.has('is_exclusive')) {
    db.exec('ALTER TABLE vault_credentials ADD COLUMN is_exclusive INTEGER NOT NULL DEFAULT 0');
  }
  if (!existingCols.has('created_by_email')) {
    db.exec("ALTER TABLE vault_credentials ADD COLUMN created_by_email TEXT NOT NULL DEFAULT ''");
  }
  if (!existingCols.has('created_by_name')) {
    db.exec("ALTER TABLE vault_credentials ADD COLUMN created_by_name TEXT NOT NULL DEFAULT ''");
  }
}
