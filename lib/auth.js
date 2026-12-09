'use strict';

const crypto = require('node:crypto');

const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // secondes (30 jours)

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

function parseCookies(header = '') {
  const cookies = {};
  header.split(';').forEach((part) => {
    const index = part.indexOf('=');
    if (index < 0) return;
    const key = part.slice(0, index).trim();
    if (key) cookies[key] = decodeURIComponent(part.slice(index + 1).trim());
  });
  return cookies;
}

function cookieSecure() {
  return process.env.COOKIE_SECURE === 'true' || Boolean(process.env.VERCEL);
}

function sessionCookie(token, maxAge = SESSION_MAX_AGE) {
  const parts = [
    `lokas_session=${token}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (cookieSecure() && token) parts.push('Secure');
  return parts.join('; ');
}

module.exports = {
  SESSION_MAX_AGE,
  hashPassword,
  verifyPassword,
  randomToken,
  parseCookies,
  sessionCookie
};
