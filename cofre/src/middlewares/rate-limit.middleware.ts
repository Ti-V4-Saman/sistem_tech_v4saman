import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyResolver?: (req: Request) => string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, number[]>();

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const windowStart = now - options.windowMs;
    const rawKey = options.keyResolver ? options.keyResolver(req) : req.ip || 'unknown';
    const key = `${options.keyPrefix}:${rawKey}`;

    const timestamps = buckets.get(key) ?? [];
    const recent = timestamps.filter((ts) => ts > windowStart);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      next(
        new AppError(
          429,
          'RATE_LIMIT_EXCEEDED',
          'Muitas tentativas em sequência. Aguarde alguns instantes antes de tentar novamente.',
        ),
      );
      return;
    }

    recent.push(now);
    buckets.set(key, recent);

    if (buckets.size > 5000) {
      for (const [bucketKey, list] of buckets.entries()) {
        const filtered = list.filter((ts) => ts > windowStart);
        if (filtered.length === 0) {
          buckets.delete(bucketKey);
        } else {
          buckets.set(bucketKey, filtered);
        }
      }
    }

    next();
  };
}
