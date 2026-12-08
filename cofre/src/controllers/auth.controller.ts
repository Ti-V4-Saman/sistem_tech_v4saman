import type { Request, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import {
  loginInputSchema,
  setupAdminInputSchema,
  toActorOutputDto,
  toAuthUserDto,
} from '../dtos/auth.dto.js';
import { clearSessionCookie, setSessionCookie } from '../middlewares/auth.middleware.js';
import type { AuthService } from '../services/auth.service.js';
import { AppError } from '../utils/errors.js';

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: AppConfig,
  ) {}

  status = (_req: Request, res: Response): void => {
    const status = this.authService.getAuthStatus();
    res.status(200).json({ data: status });
  };

  setup = async (req: Request, res: Response): Promise<void> => {
    const input = setupAdminInputSchema.parse(req.body);
    const session = await this.authService.setupInitialAdmin(input);
    setSessionCookie(res, this.config, session.sessionToken, session.expiresAt);
    res.status(201).json({
      data: {
        user: toAuthUserDto(session.user),
        csrfToken: session.csrfToken,
      },
    });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const input = loginInputSchema.parse(req.body);
    const session = await this.authService.login(input);
    setSessionCookie(res, this.config, session.sessionToken, session.expiresAt);
    res.status(200).json({
      data: {
        user: toAuthUserDto(session.user),
        csrfToken: session.csrfToken,
      },
    });
  };

  me = (req: Request, res: Response): void => {
    if (!req.actor) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida.');
    }
    res.status(200).json({
      data: {
        user: toActorOutputDto(req.actor),
      },
    });
  };

  logout = (req: Request, res: Response): void => {
    if (req.actor) {
      this.authService.logout(req.actor.sessionId);
    }
    clearSessionCookie(res, this.config);
    res.status(200).json({ data: { loggedOut: true } });
  };
}
