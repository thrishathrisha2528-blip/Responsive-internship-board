const { createHash, randomBytes } = require('node:crypto');

const sessionCookieName = 'internhub_session';

function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function readSessionToken(request) {
  const cookies = String(request.headers.cookie || '').split(';');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== sessionCookieName) continue;
    const token = cookie.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }
  return null;
}

function setSessionCookie(response, token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const sameSite = process.env.NODE_ENV === 'production' ? 'None' : 'Lax';
  const attributes = `HttpOnly; SameSite=${sameSite}${secure}`;
  response.setHeader('Set-Cookie', ['/api/auth', '/api/applications'].map(path =>
    `${sessionCookieName}=${token}; ${attributes}; Path=${path}; Max-Age=${maxAgeSeconds}`
  ));
}

function clearSessionCookie(response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const sameSite = process.env.NODE_ENV === 'production' ? 'None' : 'Lax';
  const attributes = `HttpOnly; SameSite=${sameSite}${secure}`;
  response.setHeader('Set-Cookie', ['/api/auth', '/api/applications'].map(path =>
    `${sessionCookieName}=; ${attributes}; Path=${path}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  ));
}

module.exports = {
  clearSessionCookie,
  createSessionToken,
  hashSessionToken,
  readSessionToken,
  setSessionCookie
};
