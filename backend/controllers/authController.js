'use strict';

const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signToken } = require('../utils/token');
const { setAuthCookie, clearAuthCookie } = require('../utils/cookies');
const { toUserDTO } = require('../utils/serializers');

let dummyHash;

/**
 * Runs a bcrypt comparison against a throwaway hash so a login for an unknown
 * email takes about as long as one for a real account (no timing hint).
 *
 * @param {string} password
 * @returns {Promise<void>}
 */
async function spendComparisonTime(password) {
  // eslint-disable-next-line global-require
  const bcrypt = require('bcryptjs');
  if (!dummyHash) dummyHash = await User.hashPassword('not-a-real-password');
  await bcrypt.compare(password, dummyHash);
}

/**
 * POST /api/auth/register - creates a HOST account.
 * Input: { name, email, password }.
 * Output: 201 { success, message, user, pendingApproval?, token? }. The host is
 * approved immediately (and logged in) when AUTO_APPROVE_HOSTS=true; otherwise
 * the account is "pending" and nothing is logged in. Admins cannot be created here.
 */
const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (await User.exists({ email })) {
    throw new AppError('An account with this email already exists.', 409, { code: 'EMAIL_TAKEN' });
  }

  const status = env.AUTO_APPROVE_HOSTS ? 'approved' : 'pending';
  const user = await User.create({
    name,
    email,
    passwordHash: await User.hashPassword(password),
    role: 'host',
    status,
  });

  if (status === 'pending') {
    return res.status(201).json({
      success: true,
      pendingApproval: true,
      message: 'Account created. An administrator must approve it before you can log in.',
      user: toUserDTO(user),
    });
  }

  const token = signToken(user._id);
  setAuthCookie(res, token);
  return res.status(201).json({
    success: true,
    message: 'Account created. Welcome!',
    user: toUserDTO(user),
    ...(env.ENABLE_BEARER_FALLBACK ? { token } : {}),
  });
});

/**
 * POST /api/auth/login - logs in any role.
 * Input: { email, password }.
 * Output: 200 { success, user, token? }. Sets the HTTP-only cookie. The token is
 * returned in the body only when ENABLE_BEARER_FALLBACK=true.
 * Wrong email or password always gives the same generic 401. A correct password
 * on a pending or blocked account gives a clear 403 message.
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+passwordHash name email role status createdAt');
  const passwordOk = user ? await user.verifyPassword(password) : false;
  if (!user) await spendComparisonTime(password);
  if (!passwordOk) throw new AppError('Invalid email or password.', 401, { code: 'BAD_CREDENTIALS' });

  if (user.status === 'blocked') {
    throw new AppError('Your account has been blocked. Please contact the administrator.', 403, {
      code: 'ACCOUNT_BLOCKED',
    });
  }
  if (user.status !== 'approved') {
    throw new AppError('Your account is awaiting administrator approval.', 403, { code: 'ACCOUNT_PENDING' });
  }

  const token = signToken(user._id);
  setAuthCookie(res, token);
  return res.json({
    success: true,
    user: toUserDTO(user),
    ...(env.ENABLE_BEARER_FALLBACK ? { token } : {}),
  });
});

/**
 * POST /api/auth/logout - clears the session cookie.
 * Input: none. Output: 200 { success, message }.
 */
const logout = asyncHandler(async (req, res) => {
  clearAuthCookie(res);
  res.json({ success: true, message: 'Logged out.' });
});

/**
 * GET /api/auth/me - the current session's user (requires authentication).
 * Input: none (cookie or Bearer token). Output: 200 { success, user }.
 */
const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select('name email role status createdAt').lean();
  if (!user) throw new AppError('This account no longer exists.', 401, { code: 'UNAUTHENTICATED' });
  res.json({ success: true, user: toUserDTO(user) });
});

module.exports = { register, login, logout, me };
