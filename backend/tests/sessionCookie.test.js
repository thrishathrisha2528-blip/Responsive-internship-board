const assert = require('node:assert/strict');
const { test } = require('node:test');
const { clearSessionCookie, setSessionCookie } = require('../auth/sessions');

function getSetCookieHeaders(callback) {
  let cookie;
  callback({
    setHeader(name, value) {
      assert.equal(name, 'Set-Cookie');
      cookie = value;
    }
  });
  return cookie;
}

test('session cookies use Lax locally and None plus Secure in production', () => {
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    const developmentCookies = getSetCookieHeaders(response =>
      setSessionCookie(response, 'token', 60)
    );
    assert.equal(developmentCookies.length, 2);
    assert.match(developmentCookies[0], /SameSite=Lax/);
    assert.match(developmentCookies[0], /Path=\/api\/auth;/);
    assert.match(developmentCookies[1], /Path=\/api\/applications;/);
    assert.doesNotMatch(developmentCookies[0], /; Secure/);

    process.env.NODE_ENV = 'production';
    const productionCookies = getSetCookieHeaders(response =>
      setSessionCookie(response, 'token', 60)
    );
    assert.equal(productionCookies.length, 2);
    assert.match(productionCookies[0], /SameSite=None/);
    assert.match(productionCookies[0], /; Secure/);
    assert.ok(productionCookies.every(cookie => /SameSite=None/.test(cookie) && /; Secure/.test(cookie)));

    const clearedCookies = getSetCookieHeaders(clearSessionCookie);
    assert.equal(clearedCookies.length, 2);
    assert.ok(clearedCookies.some(cookie => /Path=\/api\/auth; Max-Age=0/.test(cookie)));
    assert.ok(clearedCookies.some(cookie => /Path=\/api\/applications; Max-Age=0/.test(cookie)));
    assert.ok(clearedCookies.every(cookie => /SameSite=None/.test(cookie) && /; Secure/.test(cookie)));
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});
