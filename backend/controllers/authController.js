const database = require('../database/connection');
const { hashPassword, verifyPassword } = require('../auth/passwords');
const {
  clearSessionCookie,
  createSessionToken,
  hashSessionToken,
  readSessionToken,
  setSessionCookie
} = require('../auth/sessions');
const { createHttpError } = require('../middleware/errorHandler');

const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email };
}

function createSession(userId) {
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = now + sessionDurationMs;
  database.transaction(() => {
    database.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
    database.prepare(`
      INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(tokenHash, userId, now, expiresAt);
  })();
  return token;
}

function sendAuthenticatedResponse(response, user, token, statusCode) {
  setSessionCookie(response, token, sessionDurationMs / 1000);
  response.status(statusCode).json({
    status: 'success',
    data: { user: publicUser(user) }
  });
}

async function register(request, response, next) {
  try {
    const { name, email, password } = request.validatedAuth;
    const passwordHash = await hashPassword(password);
    const token = createSessionToken();
    const tokenHash = hashSessionToken(token);
    const now = Date.now();
    const expiresAt = now + sessionDurationMs;
    let user;

    try {
      user = database.transaction(() => {
        const result = database.prepare(`
          INSERT INTO users (name, email, password_hash)
          VALUES (?, ?, ?)
        `).run(name, email, passwordHash);
        const createdUser = database.prepare(`
          SELECT id, name, email FROM users WHERE id = ?
        `).get(result.lastInsertRowid);
        database.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
        database.prepare(`
          INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
          VALUES (?, ?, ?, ?)
        `).run(tokenHash, createdUser.id, now, expiresAt);
        return createdUser;
      })();
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw createHttpError(409, 'An account with this email already exists');
      }
      throw error;
    }

    sendAuthenticatedResponse(response, user, token, 201);
  } catch (error) {
    next(error);
  }
}

async function login(request, response, next) {
  try {
    const { email, password } = request.validatedAuth;
    const user = database.prepare(`
      SELECT id, name, email, password_hash FROM users WHERE email = ?
    `).get(email);
    const passwordMatches = await verifyPassword(password, user && user.password_hash);
    if (!user || !passwordMatches) {
      throw createHttpError(401, 'Email or password is incorrect');
    }

    sendAuthenticatedResponse(response, user, createSession(user.id), 200);
  } catch (error) {
    next(error);
  }
}

function getSession(request, response) {
  response.json({
    status: 'success',
    data: { user: publicUser(request.authenticatedUser) }
  });
}

function logout(request, response, next) {
  try {
    const token = readSessionToken(request);
    if (token) {
      database.prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
        .run(hashSessionToken(token));
    }
    clearSessionCookie(response);
    response.json({ status: 'success', data: { message: 'You have been logged out' } });
  } catch (error) {
    next(error);
  }
}

module.exports = { getSession, login, logout, register };
