'use strict';

const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { AUTH_COOKIE_NAME, clearAuthCookie } = require('../utils/cookies');
const { verifyToken } = require('../utils/token');

/**
 * Finds the session token: the HTTP-only cookie first, then (only when
 * ENABLE_BEARER_FALLBACK=true) an "Authorization: Bearer <token>" header.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function extractToken(req) {
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) return req.cookies[AUTH_COOKIE_NAME];
  if (env.ENABLE_BEARER_FALLBACK) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) return header.slice(7).trim() || null;
  }
  return null;
}

/**
 * Requires a valid session. Verifies the JWT, then loads the user's CURRENT
 * role and status from the database, so a host who gets blocked loses access on
 * their very next request. Pending and blocked accounts are refused.
 *
 * Sets: req.user = { id: ObjectId, role, status }.
 * Fails: 401 (no/invalid/expired token or deleted user), 403 (pending/blocked).
 *
 * @type {import('express').RequestHandler}
 */
async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) throw new AppError('Authentication required. Please log in.', 401, { code: 'UNAUTHENTICATED' });

    let payload;
    try {
      payload = verifyToken(token);
    } catch (err) {
      clearAuthCookie(res);
      const message =
        err.name === 'TokenExpiredError'
          ? 'Your session has expired. Please log in again.'
          : 'Invalid session. Please log in again.';
      throw new AppError(message, 401, { code: 'UNAUTHENTICATED' });
    }

    if (!mongoose.isValidObjectId(payload.sub)) {
      clearAuthCookie(res);
      throw new AppError('Invalid session. Please log in again.', 401, { code: 'UNAUTHENTICATED' });
    }

    const user = await User.findOne({ _id: payload.sub, deletedAt: null }).select('role status').lean();
    if (!user) {
      clearAuthCookie(res);
      throw new AppError('This account no longer exists.', 401, { code: 'UNAUTHENTICATED' });
    }
    if (user.status === 'blocked') {
      throw new AppError('Your account has been blocked. Please contact the administrator.', 403, {
        code: 'ACCOUNT_BLOCKED',
      });
    }
    if (user.status !== 'approved') {
      throw new AppError('Your account is awaiting administrator approval.', 403, { code: 'ACCOUNT_PENDING' });
    }

    req.user = { id: user._id, role: user.role, status: user.status };
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Allows only the listed roles. Must run after authenticate().
 *
 * @param {...('admin'|'host')} roles - Allowed roles.
 * @returns {import('express').RequestHandler}
 */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to do that.', 403, { code: 'FORBIDDEN' }));
    }
    return next();
  };
}

module.exports = { authenticate, requireRole };
