'use strict';

const express = require('express');
const { register, login, logout, me } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiters');
const { validate } = require('../middleware/validate');
const { registerRules, loginRules } = require('../middleware/validators');

const router = express.Router();

// Only register and login are brute-force targets, so only they get the strict
// 10 / 15 min limit (the app calls /me on every page load).
router.post('/register', authLimiter, validate(registerRules), register);
router.post('/login', authLimiter, validate(loginRules), login);
router.post('/logout', logout);
router.get('/me', authenticate, me);

module.exports = router;
