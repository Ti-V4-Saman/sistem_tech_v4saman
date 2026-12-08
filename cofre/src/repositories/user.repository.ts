import type { DatabaseSync } from 'node:sqlite';
import type { CofreSessionRecord, CofreUserRecord, CofreUserRole } from '../models/cofre-user.model.js';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  password_hash: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  csrf_token: string;
  expires_at: string;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
}

function mapUser(row: UserRow): CofreUserRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as CofreUserRole,
    passwordHash: row.password_hash,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSession(row: SessionRow): CofreSessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    csrfToken: row.csrf_token,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
  };
}

export class UserRepository {
  constructor(private readonly db: DatabaseSync) {}

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) as total FROM cofre_users').get() as { total: number };
    return Number(row?.total ?? 0);
  }

  findByEmail(email: string): CofreUserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM cofre_users WHERE lower(email) = lower(?) LIMIT 1')
      .get(email.trim()) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  findById(id: string): CofreUserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM cofre_users WHERE id = ? LIMIT 1')
      .get(id) as UserRow | undefined;
    return row ? mapUser(row) : null;
  }

  createUser(user: CofreUserRecord): void {
    this.db
      .prepare(
        `INSERT INTO cofre_users (id, email, name, role, password_hash, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.email.trim().toLowerCase(),
        user.name.trim(),
        user.role,
        user.passwordHash,
        user.isActive ? 1 : 0,
        user.createdAt,
        user.updatedAt,
      );
  }

  createSession(session: CofreSessionRecord): void {
    this.db
      .prepare(
        `INSERT INTO cofre_sessions (id, user_id, token_hash, csrf_token, expires_at, created_at, last_seen_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        session.id,
        session.userId,
        session.tokenHash,
        session.csrfToken,
        session.expiresAt,
        session.createdAt,
        session.lastSeenAt,
        session.revokedAt,
      );
  }

  findActiveSessionByTokenHash(tokenHash: string, nowIso: string): CofreSessionRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM cofre_sessions
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?
         LIMIT 1`,
      )
      .get(tokenHash, nowIso) as SessionRow | undefined;
    return row ? mapSession(row) : null;
  }

  touchSession(sessionId: string, nowIso: string): void {
    this.db
      .prepare('UPDATE cofre_sessions SET last_seen_at = ? WHERE id = ?')
      .run(nowIso, sessionId);
  }

  revokeSession(sessionId: string, nowIso: string): void {
    this.db
      .prepare('UPDATE cofre_sessions SET revoked_at = ? WHERE id = ?')
      .run(nowIso, sessionId);
  }

  revokeAllUserSessions(userId: string, nowIso: string): void {
    this.db
      .prepare('UPDATE cofre_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(nowIso, userId);
  }
}
