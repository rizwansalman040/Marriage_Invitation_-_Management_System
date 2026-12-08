'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');

/**
 * Signs a session token. Only the user id is stored (as "sub"); role and status
 * are always re-read from the database so changes apply immediately.
 *
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @returns {string} Signed JWT valid for JWT_EXPIRES_IN.
 */
function signToken(userId) {
  return jwt.sign({}, env.JWT_SECRET, {
    subject: String(userId),
    expiresIn: env.JWT_EXPIRES_IN,
    algorithm: 'HS256',
  });
}

/**
 * Verifies a session token.
 *
 * @param {string} token
 * @returns {import('jsonwebtoken').JwtPayload} Decoded payload.
 * @throws {Error} TokenExpiredError / JsonWebTokenError when invalid.
 */
function verifyToken(token) {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
}

module.exports = { signToken, verifyToken };
