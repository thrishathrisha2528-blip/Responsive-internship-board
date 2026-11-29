const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { getSession, login, logout, register } = require('../controllers/authController');
const { authenticateSession } = require('../middleware/authenticateSession');
const { validateAuthRequest } = require('../middleware/validateRequest');

const router = express.Router();
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler(request, response) {
    response.status(429).json({
      status: 'error',
      message: 'Too many authentication attempts. Please try again later.'
    });
  }
});

router.use((request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
router.post('/register', loginRateLimit, validateAuthRequest('register'), register);
router.post('/login', loginRateLimit, validateAuthRequest('login'), login);
router.get('/me', authenticateSession, getSession);
router.post('/logout', logout);

module.exports = router;
