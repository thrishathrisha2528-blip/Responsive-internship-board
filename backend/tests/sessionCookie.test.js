const assert = require('node:assert/strict');
const { test } = require('node:test');
const { clearSessionCookie, setSessionCookie } = require('../auth/sessions');

function getSetCookieHeader(callback) {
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
    const developmentCookie = getSetCookieHeader(response =>
      setSessionCookie(response, 'token', 60)
    );
    assert.match(developmentCookie, /SameSite=Lax/);
    assert.doesNotMatch(developmentCookie, /; Secure/);

    process.env.NODE_ENV = 'production';
    const productionCookie = getSetCookieHeader(response =>
      setSessionCookie(response, 'token', 60)
    );
    assert.match(productionCookie, /SameSite=None/);
    assert.match(productionCookie, /; Secure/);

    const clearedCookie = getSetCookieHeader(clearSessionCookie);
    assert.match(clearedCookie, /SameSite=None/);
    assert.match(clearedCookie, /; Secure/);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});
