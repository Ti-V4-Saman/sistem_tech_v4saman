import crypto from 'node:crypto';
import type { LoginInput, SetupAdminInput } from '../dtos/auth.dto.js';
import type { AuthActor, CofreUserRecord } from '../models/cofre-user.model.js';
import type { UserRepository } from '../repositories/user.repository.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 horas

export interface AuthenticatedSessionResult {
  user: CofreUserRecord;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

export class AuthService {
  private dummyHashPromise: Promise<string>;

  constructor(private readonly userRepo: UserRepository) {
    this.dummyHashPromise = hashPassword('cofre-constant-time-dummy-password-987654');
  }

  getAuthStatus(): { needsSetup: boolean } {
    return { needsSetup: this.userRepo.countUsers() === 0 };
  }

  async setupInitialAdmin(input: SetupAdminInput): Promise<AuthenticatedSessionResult> {
    if (this.userRepo.countUsers() > 0) {
      throw new AppError(409, 'SETUP_ALREADY_COMPLETED', 'O cofre já foi inicializado. Faça login com sua conta.');
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(input.password);
    const user: CofreUserRecord = {
      id: crypto.randomUUID(),
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      role: 'admin',
      passwordHash,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    this.userRepo.createUser(user);
    return this.createSessionForUser(user);
  }

  async createAdditionalUser(input: SetupAdminInput, role: 'admin' | 'operator' = 'operator'): Promise<CofreUserRecord> {
    const existing = this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'USER_ALREADY_EXISTS', 'Já existe uma conta cadastrada com este e-mail.');
    }
    const now = new Date().toISOString();
    const user: CofreUserRecord = {
      id: crypto.randomUUID(),
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      role,
      passwordHash: await hashPassword(input.password),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.userRepo.createUser(user);
    return user;
  }

  async login(input: LoginInput): Promise<AuthenticatedSessionResult> {
    const user = this.userRepo.findByEmail(input.email);
    const hashToCheck = user ? user.passwordHash : await this.dummyHashPromise;
    const valid = await verifyPassword(input.password, hashToCheck);

    if (!user || !valid || !user.isActive) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Credenciais inválidas.');
    }

    return this.createSessionForUser(user);
  }

  validateSession(rawToken: string): AuthActor | null {
    if (!rawToken || rawToken.length < 20) {
      return null;
    }
    const nowIso = new Date().toISOString();
    const tokenHash = sha256Hex(rawToken);
    const session = this.userRepo.findActiveSessionByTokenHash(tokenHash, nowIso);
    if (!session) {
      return null;
    }

    const user = this.userRepo.findById(session.userId);
    if (!user || !user.isActive) {
      return null;
    }

    this.userRepo.touchSession(session.id, nowIso);

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };
  }

  /**
   * Login único: a identidade já foi validada pelo TechOps (gateway super-admin).
   * Localiza a conta do Cofre pelo e-mail (preservando dados existentes) ou provisiona
   * uma nova, sem senha utilizável.
   * Quando `sharedOwnerEmail` está configurado, todos os super-admins compartilham o
   * mesmo cofre corporativo (`userId` do owner), mas `email` e `name` preservam quem
   * realmente executou a ação na trilha de auditoria.
   */
  async resolveGatewayActor(
    email: string,
    name: string,
    sharedOwnerEmail?: string,
  ): Promise<AuthActor | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.findOrProvisionGatewayUser(normalizedEmail, name);
    if (!user.isActive) {
      return null;
    }

    let workspaceUserId = user.id;
    const normalizedSharedOwner = sharedOwnerEmail?.trim().toLowerCase();
    if (normalizedSharedOwner && normalizedSharedOwner !== normalizedEmail) {
      const owner = await this.findOrProvisionGatewayUser(normalizedSharedOwner, normalizedSharedOwner);
      workspaceUserId = owner.id;
    }

    return {
      userId: workspaceUserId,
      email: user.email,
      name: user.name,
      role: user.role,
      sessionId: 'gateway',
      csrfToken: '',
    };
  }

  private async findOrProvisionGatewayUser(email: string, name: string): Promise<CofreUserRecord> {
    let user = this.userRepo.findByEmail(email);
    if (!user) {
      const now = new Date().toISOString();
      user = {
        id: crypto.randomUUID(),
        email,
        name: name.trim().slice(0, 100) || email,
        role: 'admin',
        passwordHash: await hashPassword(generateOpaqueToken(48)),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      this.userRepo.createUser(user);
    }
    return user;
  }

  logout(sessionId: string): void {
    this.userRepo.revokeSession(sessionId, new Date().toISOString());
  }

  private createSessionForUser(user: CofreUserRecord): AuthenticatedSessionResult {
    const sessionToken = generateOpaqueToken(32);
    const csrfToken = generateOpaqueToken(24);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    this.userRepo.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: sha256Hex(sessionToken),
      csrfToken,
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      revokedAt: null,
    });

    return {
      user,
      sessionToken,
      csrfToken,
      expiresAt,
    };
  }
}
