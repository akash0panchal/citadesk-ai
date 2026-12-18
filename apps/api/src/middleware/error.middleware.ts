import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/app-error.js';

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    stack?: string;
  };
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(
    new AppError(404, `Route ${req.method} ${req.originalUrl} not found`, {
      code: 'ROUTE_NOT_FOUND',
    }),
  );
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const body: ErrorResponseBody = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    };
    res.status(400).json(body);
    return;
  }

  if (err instanceof AppError) {
    const body: ErrorResponseBody = {
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
        ...(env.NODE_ENV === 'development' && err.stack !== undefined ? { stack: err.stack } : {}),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    const body: ErrorResponseBody = {
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload',
      },
    };
    res.status(400).json(body);
    return;
  }

  const unexpected = err instanceof Error ? err : new Error(String(err));
  console.error('[error]', unexpected);

  const body: ErrorResponseBody = {
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.NODE_ENV === 'production' ? 'Internal server error' : unexpected.message,
      ...(env.NODE_ENV === 'development' && unexpected.stack !== undefined
        ? { stack: unexpected.stack }
        : {}),
    },
  };
  res.status(500).json(body);
};
