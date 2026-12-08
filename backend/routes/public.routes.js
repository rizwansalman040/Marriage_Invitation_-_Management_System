'use strict';

const express = require('express');
const { getPublicInvite, submitRsvp } = require('../controllers/publicController');
const { rsvpLimiter } = require('../middleware/rateLimiters');
const { validate } = require('../middleware/validate');
const { tokenRules, rsvpRules } = require('../middleware/validators');

const router = express.Router();

// 100% public: the unguessable invite token is the only credential.
router.get('/public/:inviteToken', validate(tokenRules), getPublicInvite);
router.post('/public/:inviteToken/rsvp', rsvpLimiter, validate(rsvpRules), submitRsvp);

module.exports = router;
