export interface AppErrorOptions {
  code?: string;
  details?: unknown;
  isOperational?: boolean;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(statusCode: number, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = options.code ?? 'APP_ERROR';
    this.isOperational = options.isOperational ?? true;
    if (options.details !== undefined) {
      this.details = options.details;
    }

    Error.captureStackTrace(this, this.constructor);
  }
}
