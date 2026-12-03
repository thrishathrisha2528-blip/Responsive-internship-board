const logger = require('../logger');

function requestLogger(request, response, next) {
  const startedAt = process.hrtime.bigint();

  response.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const statusCode = response.statusCode;
    const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
    const route = request.route ? request.route.path : 'unmatched';

    logger[level]('http.request.completed', {
      method: request.method,
      route,
      statusCode,
      durationMs: Math.round(durationMs)
    });
  });

  next();
}

module.exports = requestLogger;
