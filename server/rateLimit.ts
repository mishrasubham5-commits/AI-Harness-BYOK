import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from './auth.ts';

interface BucketEntry {
  timestamps: number[];
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string }) {
  const buckets = new Map<string, BucketEntry>();

  // Periodic cleanup to avoid unbounded memory growth
  const timer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, entry] of buckets.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
      if (entry.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 30_000));
  timer.unref?.();

  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const key = req.authUser?.uid || req.ip || 'anonymous';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const entry = buckets.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

    if (entry.timestamps.length >= options.maxRequests) {
      const retryAfterSec = Math.ceil((entry.timestamps[0] + options.windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(retryAfterSec, 1)));
      res.status(429).json({ error: options.message });
      return;
    }

    entry.timestamps.push(now);
    buckets.set(key, entry);
    next();
  };
}
