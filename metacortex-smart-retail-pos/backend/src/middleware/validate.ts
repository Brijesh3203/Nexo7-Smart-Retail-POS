import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { AppError } from './auth';

function sanitizeObject(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/[<>]/g, '').trim();
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeObject);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeObject(v);
    }
    return out;
  }
  return value;
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const sanitized = sanitizeObject(req.body);
      req.body = schema.parse(sanitized);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          new AppError(
            err.errors.map((e) => `${e.path.join('.') || 'body'}: ${e.message}`).join('; '),
            400,
            'VALIDATION_ERROR',
            err.errors
          )
        );
        return;
      }
      next(err);
    }
  };
}
