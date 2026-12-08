import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthActor } from '../models/cofre-user.model.js';
import { logger } from '../utils/logger.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      actor?: AuthActor;
    }
  }
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId =
    incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    logger.info({
      message: 'http_request',
      requestId,
      userId: req.actor?.userId,
      action: `${req.method} ${req.path}`,
      statusCode: res.statusCode,
      latencyMs: Date.now() - startedAt,
    });
  });

  next();
}
