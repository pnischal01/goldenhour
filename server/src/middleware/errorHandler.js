import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { env } from '../config/env.js';

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        message: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    const issues = err.issues || err.errors || [];
    return res.status(400).json({
      error: {
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: issues.map((e) => ({
          path: e.path.join('.'),
          message: e.message,
        })),
      },
    });
  }

  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      error: {
        message: `Duplicate value for ${field}`,
        code: 'DUPLICATE_KEY',
      },
    });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({
      error: {
        message: 'Invalid identifier format',
        code: 'INVALID_ID',
      },
    });
  }

  if (err?.name === 'ValidationError') {
    return res.status(400).json({
      error: {
        message: err.message,
        code: 'MODEL_VALIDATION_ERROR',
      },
    });
  }

  if (!env.isProduction && env.nodeEnv !== 'test') {
    console.error('[Error]', err);
  }

  return res.status(500).json({
    error: {
      message: 'Internal server error',
      code: 'INTERNAL_ERROR',
    },
  });
}
