const { nodeEnv } = require('../config/env');

class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function parsePositiveIntId(rawId, label = 'id') {
  const value = String(rawId || '').trim();
  if (!/^[1-9]\d*$/.test(value)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label}: must be a positive integer`);
  }
  return value;
}

function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`,
    },
  });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  // Handle malformed JSON request body
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
  }

  // PostgreSQL error mappings
  if (err.code === '23505') {
    return res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'Resource already exists or conflicts with an existing record',
      },
    });
  }

  if (err.code === '23503' || err.code === '23514' || err.code === '22P02') {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid data violates database constraints',
      },
    });
  }

  console.error('Unhandled server error:', err);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: nodeEnv === 'production' ? 'An unexpected error occurred' : err.message,
    },
  });
}

module.exports = {
  AppError,
  asyncHandler,
  parsePositiveIntId,
  notFoundHandler,
  errorHandler,
};
