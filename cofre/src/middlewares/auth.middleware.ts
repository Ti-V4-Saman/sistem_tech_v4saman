import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import type { AuthService } from '../services/auth.service.js';
import { safeEqual } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function getSessionCookieName(config: AppConfig): string {
  return config.APP_ENV === 'production' ? '__Host-cofre_sid' : 'cofre_sid';
}

export function setSessionCookie(res: Response, config: AppConfig, token: string, expiresAt: Date): void {
  res.cookie(getSessionCookieName(config), token, {
    httpOnly: true,
    secure: config.APP_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response, config: AppConfig): void {
  res.clearCookie(getSessionCookieName(config), {
    httpOnly: true,
    secure: config.APP_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  });
}

/**
 * Modo módulo (login único com o TechOps): aceita SOMENTE requisições do gateway que
 * provem o segredo compartilhado. Sem cookie de sessão próprio, não há CSRF a mitigar
 * (o gateway autentica por Authorization header, que o navegador não envia sozinho).
 */
function createGatewayAuthMiddleware(
  authService: AuthService,
  sharedSecret: string,
  sharedOwnerEmail?: string,
) {
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  return async function requireGatewayAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
      const providedSecret = req.header('x-gateway-secret') ?? '';
      if (!providedSecret || !safeEqual(providedSecret, sharedSecret)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Acesso permitido apenas pelo TechOps.');
      }

      const email = req.header('x-gateway-user-email') ?? '';
      if (email.length > 160 || !EMAIL_PATTERN.test(email)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Identidade do usuário ausente.');
      }

      let name = '';
      try {
        name = decodeURIComponent(req.header('x-gateway-user-name') ?? '');
      } catch {
        name = '';
      }

      const actor = await authService.resolveGatewayActor(email, name, sharedOwnerEmail);
      if (!actor) {
        throw new AppError(403, 'FORBIDDEN', 'Usuário desativado no Cofre.');
      }

      req.actor = actor;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createAuthMiddleware(authService: AuthService, config: AppConfig) {
  if (config.GATEWAY_SHARED_SECRET) {
    return createGatewayAuthMiddleware(
      authService,
      config.GATEWAY_SHARED_SECRET,
      config.SHARED_VAULT_OWNER_EMAIL,
    );
  }

  const cookieName = getSessionCookieName(config);
  const allowedOriginSet = new Set(config.allowedOrigins);

  return function requireAuth(req: Request, _res: Response, next: NextFunction): void {
    const rawToken = typeof req.cookies?.[cookieName] === 'string' ? req.cookies[cookieName] : '';
    const actor = authService.validateSession(rawToken);
    if (!actor) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sessão ausente ou expirada. Faça login novamente.'));
      return;
    }

    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      const origin = req.header('origin');
      if (origin && !allowedOriginSet.has(origin)) {
        next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Origem da requisição não autorizada.'));
        return;
      }

      const providedCsrf = req.header('x-csrf-token') ?? '';
      if (!providedCsrf || !safeEqual(providedCsrf, actor.csrfToken)) {
        next(new AppError(403, 'CSRF_TOKEN_INVALID', 'Token CSRF ausente ou inválido.'));
        return;
      }
    }

    req.actor = actor;
    next();
  };
}
