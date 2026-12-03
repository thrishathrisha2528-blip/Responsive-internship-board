const database = require('../database/connection');
const { hashSessionToken, readSessionToken } = require('../auth/sessions');

async function authenticateSession(request, response, next) {
  try {
    const token = readSessionToken(request);
    if (!token) {
      response.status(401).json({ status: 'error', message: 'Authentication is required' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const result = await database.query(`
      SELECT users.id, users.name, users.email, auth_sessions.expires_at
      FROM auth_sessions
      JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_hash = $1 AND auth_sessions.expires_at > $2
    `, [tokenHash, Date.now()]);
    const session = result.rows[0];
    if (!session) {
      await database.query('DELETE FROM auth_sessions WHERE token_hash = $1', [tokenHash]);
      response.status(401).json({ status: 'error', message: 'Authentication is required' });
      return;
    }

    request.authenticatedUser = session;
    request.authenticatedSessionToken = token;
    request.authenticatedSessionExpiresAt = Number(session.expires_at);
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { authenticateSession };
