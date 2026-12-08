export type CofreUserRole = 'admin' | 'operator';

export interface CofreUserRecord {
  id: string;
  email: string;
  name: string;
  role: CofreUserRole;
  passwordHash: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CofreSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  expiresAt: string;
  createdAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
}

export interface AuthActor {
  userId: string;
  email: string;
  name: string;
  role: CofreUserRole;
  sessionId: string;
  csrfToken: string;
}
