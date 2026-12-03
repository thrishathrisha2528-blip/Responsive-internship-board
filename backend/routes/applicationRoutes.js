const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { createApplication } = require('../controllers/applicationController');
const { authenticateSession } = require('../middleware/authenticateSession');
const { validateApplicationRequest } = require('../middleware/validateRequest');
const logger = require('../logger');

function createApplicationRateLimiter({ limit, windowMs } = {}) {
  const maximum = limit === undefined
    ? Number(process.env.APPLICATION_RATE_LIMIT_MAX || 20)
    : limit;
  const duration = windowMs === undefined
    ? Number(process.env.APPLICATION_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000)
    : windowMs;
  if (!Number.isSafeInteger(maximum) || maximum < 1 ||
      !Number.isSafeInteger(duration) || duration < 1) {
    throw new Error('Application rate-limit settings must be positive integers');
  }

  return rateLimit({
    windowMs: duration,
    limit: maximum,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler(request, response) {
      logger.warn('application.submission.failed', {
        stage: 'rate_limit',
        statusCode: 429
      });
      response.status(429).json({
        status: 'error',
        message: 'Too many applications submitted. Please try again later.'
      });
    }
  });
}

function createApplicationRouter(rateLimitOptions) {
  const router = express.Router();
  router.post(
    '/',
    createApplicationRateLimiter(rateLimitOptions),
    authenticateSession,
    validateApplicationRequest,
    createApplication
  );
  return router;
}

module.exports = createApplicationRouter();
module.exports.createApplicationRouter = createApplicationRouter;
