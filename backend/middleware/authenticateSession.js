const database = require('../database/connection');
const { hashSessionToken, readSessionToken } = require('../auth/sessions');

function authenticateSession(request, response, next) {
  try {
    const token = readSessionToken(request);
    if (!token) {
      response.status(401).json({ status: 'error', message: 'Authentication is required' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const session = database.prepare(`
      SELECT users.id, users.name, users.email
      FROM auth_sessions
      JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?
    `).get(tokenHash, Date.now());
    if (!session) {
      database.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
      response.status(401).json({ status: 'error', message: 'Authentication is required' });
      return;
    }

    request.authenticatedUser = session;
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { authenticateSession };
