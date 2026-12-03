const logger = require('../logger');

const connectionErrorCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  '28P01'
]);

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  let statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  let message = statusCode < 500 ? error.message : 'An unexpected server error occurred';

  if (error.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Request body must be valid JSON';
  } else if (error.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request body is too large';
  } else if (error.code === '23505' || error.code === '23503') {
    statusCode = 409;
    message = 'A conflicting record already exists';
  } else if (['23502', '23514', '22P02', '22001'].includes(error.code)) {
    statusCode = 400;
    message = 'Request violates data requirements';
  }

  if (typeof error.code === 'string' &&
      (error.code.startsWith('08') || connectionErrorCodes.has(error.code))) {
    logger.error('database.connection.failed', {
      errorName: error.name || 'Error',
      errorCode: error.code
    });
  }

  if (statusCode >= 500) {
    logger.error('server.unhandled_error', {
      method: request.method,
      route: request.route ? request.route.path : 'unmatched',
      errorName: error.name || 'Error',
      errorCode: error.code
    });
  }

  return response.status(statusCode).json({
    status: 'error',
    message
  });
}

module.exports = { createHttpError, errorHandler };
