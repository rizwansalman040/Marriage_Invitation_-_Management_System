'use strict';

const env = require('../config/env');

const AUTH_COOKIE_NAME = 'wis_token';

/**
 * Cookie attributes shared by set and clear (they must match for clearing to work).
 * Everything environment-specific comes from .env: Secure/SameSite follow
 * NODE_ENV and the domain follows COOKIE_DOMAIN.
 *
 * @returns {import('express').CookieOptions}
 */
function baseOptions() {
  const options = {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: '/',
  };
  if (env.COOKIE_DOMAIN) options.domain = env.COOKIE_DOMAIN;
  return options;
}

/**
 * Stores the session JWT in an HTTP-only cookie lasting as long as the token.
 *
 * @param {import('express').Response} res
 * @param {string} token - Signed JWT.
 * @returns {void}
 */
function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE_NAME, token, { ...baseOptions(), maxAge: env.JWT_EXPIRES_MS });
}

/**
 * Removes the session cookie.
 *
 * @param {import('express').Response} res
 * @returns {void}
 */
function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, baseOptions());
}

module.exports = { AUTH_COOKIE_NAME, setAuthCookie, clearAuthCookie };
