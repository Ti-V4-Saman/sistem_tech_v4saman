import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { AppConfig } from '../config/env.js';
import { isAppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function createErrorHandlerMiddleware(config: AppConfig) {
  return function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
    if (err instanceof ZodError) {
      const details: Record<string, string[]> = {};
      for (const issue of err.issues) {
        const key = issue.path.join('.') || 'payload';
        const list = details[key] ?? [];
        list.push(issue.message);
        details[key] = list;
      }
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dados de entrada inválidos. Verifique os campos destacados.',
          requestId: req.requestId,
          details,
        },
      });
      return;
    }

    if (isAppError(err)) {
      res.status(err.statusCode).json({
        error: {
          code: err.errorCode,
          message: err.message,
          requestId: req.requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }

    const isSyntaxError =
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed';

    if (isSyntaxError) {
      res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Corpo JSON inválido.',
          requestId: req.requestId,
        },
      });
      return;
    }

    const isTooLarge =
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large';

    if (isTooLarge) {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Tamanho da requisição excede o limite permitido.',
          requestId: req.requestId,
        },
      });
      return;
    }

    logger.error({
      message: 'unhandled_server_error',
      requestId: req.requestId,
      userId: req.actor?.userId,
      action: `${req.method} ${req.path}`,
      statusCode: 500,
      errorCode: 'INTERNAL_SERVER_ERROR',
      meta: config.APP_ENV === 'production' ? undefined : { reason: err instanceof Error ? err.message : 'unknown' },
    });

    res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Ocorreu um erro interno inesperado. Tente novamente.',
        requestId: req.requestId,
      },
    });
  };
}
