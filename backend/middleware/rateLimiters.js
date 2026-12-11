'use strict';

const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/**
 * Creates a per-IP limiter that answers with the API's JSON error shape.
 *
 * @param {{limit: number, message: string}} opts
 * @returns {import('express').RequestHandler}
 */
function createLimiter({ limit, message }) {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({ success: false, message, code: 'RATE_LIMITED' });
    },
  });
}

/** 300 requests / 15 min / IP for the whole API. */
const globalLimiter = createLimiter({
  limit: 300,
  message: 'Too many requests. Please slow down and try again in a few minutes.',
});

/** 10 requests / 15 min / IP for register and login. */
const authLimiter = createLimiter({
  limit: 10,
  message: 'Too many login or sign-up attempts. Please try again in 15 minutes.',
});

/** 30 requests / 15 min / IP for public RSVP submissions. */
const rsvpLimiter = createLimiter({
  limit: 30,
  message: 'Too many RSVP submissions from this connection. Please try again in a few minutes.',
});

/** AI_HOST_HOURLY_LIMIT design generations / hour / host (keyed by user, not IP). */
const aiHostLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.AI_HOST_HOURLY_LIMIT,
  keyGenerator: (req) => `host:${req.user?.id || 'anonymous'}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      code: 'AI_HOST_LIMIT',
      message: `You can generate ${env.AI_HOST_HOURLY_LIMIT} designs per hour. Please try again later or upload your own background.`,
    });
  },
});

module.exports = { globalLimiter, authLimiter, rsvpLimiter, aiHostLimiter };
