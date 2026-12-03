const database = require('../database/connection');
const withTransaction = require('../database/transaction');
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

async function createSession(userId) {
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const expiresAt = now + sessionDurationMs;

  await withTransaction(async client => {
    await client.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [now]);
    await client.query(`
      INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
      VALUES ($1, $2, $3, $4)
    `, [tokenHash, userId, now, expiresAt]);
  });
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
      user = await withTransaction(async client => {
        const inserted = await client.query(`
          INSERT INTO users (name, email, password_hash)
          VALUES ($1, $2, $3)
          RETURNING id, name, email
        `, [name, email, passwordHash]);
        const createdUser = inserted.rows[0];
        await client.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [now]);
        await client.query(`
          INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
          VALUES ($1, $2, $3, $4)
        `, [tokenHash, createdUser.id, now, expiresAt]);
        return createdUser;
      });
    } catch (error) {
      if (error.code === '23505') {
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
    const result = await database.query(`
      SELECT id, name, email, password_hash FROM users WHERE lower(email) = lower($1)
    `, [email]);
    const user = result.rows[0];
    const passwordMatches = await verifyPassword(password, user && user.password_hash);
    if (!user || !passwordMatches) {
      throw createHttpError(401, 'Email or password is incorrect');
    }

    sendAuthenticatedResponse(response, user, await createSession(user.id), 200);
  } catch (error) {
    next(error);
  }
}

function getSession(request, response) {
  const maxAgeSeconds = Math.max(
    1,
    Math.ceil((request.authenticatedSessionExpiresAt - Date.now()) / 1000)
  );
  setSessionCookie(response, request.authenticatedSessionToken, maxAgeSeconds);
  response.json({
    status: 'success',
    data: { user: publicUser(request.authenticatedUser) }
  });
}

async function logout(request, response, next) {
  try {
    const token = readSessionToken(request);
    if (token) {
      await database.query('DELETE FROM auth_sessions WHERE token_hash = $1', [
        hashSessionToken(token)
      ]);
    }
    clearSessionCookie(response);
    response.json({ status: 'success', data: { message: 'You have been logged out' } });
  } catch (error) {
    next(error);
  }
}

module.exports = { getSession, login, logout, register };
