const {
  randomBytes,
  scrypt: scryptCallback,
  scryptSync,
  timingSafeEqual
} = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(scryptCallback);
const cost = 1 << 14;
const blockSize = 8;
const parallelization = 1;
const keyLength = 64;
const options = {
  N: cost,
  r: blockSize,
  p: parallelization,
  maxmem: 64 * 1024 * 1024
};
const dummySalt = Buffer.from('internhub-auth-timing-salt');
const dummyKey = scryptSync('internhub-auth-timing-only', dummySalt, keyLength, options);

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, keyLength, options);
  return `scrypt$${cost}$${blockSize}$${parallelization}$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`;
}

async function verifyPassword(password, encodedHash) {
  const parts = typeof encodedHash === 'string' ? encodedHash.split('$') : [];
  const isValidHash = parts.length === 6 &&
    parts[0] === 'scrypt' &&
    parts[1] === String(cost) &&
    parts[2] === String(blockSize) &&
    parts[3] === String(parallelization) &&
    /^[A-Za-z0-9_-]{22}$/.test(parts[4]) &&
    /^[A-Za-z0-9_-]{86}$/.test(parts[5]);
  const salt = isValidHash ? Buffer.from(parts[4], 'base64url') : dummySalt;
  const expectedKey = isValidHash ? Buffer.from(parts[5], 'base64url') : dummyKey;
  const actualKey = await scrypt(password, salt, keyLength, options);
  const matches = timingSafeEqual(actualKey, expectedKey);
  return isValidHash && matches;
}

module.exports = { hashPassword, verifyPassword };
