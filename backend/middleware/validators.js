'use strict';

const { body, param, query } = require('express-validator');
const User = require('../models/User');
const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const { cleanText } = require('../utils/sanitize');

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
// Accepted link shapes: the current "Mr_King_<16 hex>", the earlier "Mr_King-<12 hex>", and plain 48-hex tokens.
const TOKEN_PATTERN = /^(?:[a-f0-9]{48}|[A-Za-z0-9_]{1,40}-[a-f0-9]{12}|[A-Za-z0-9_]{1,40}_[a-f0-9]{16})$/;
const PHONE_PATTERN = /^[0-9+()\-\s]*$/;

// ---------------------------------------------------------------------------
// Reusable pieces
// ---------------------------------------------------------------------------

const idParam = (name = 'id') => param(name).isMongoId().withMessage('That identifier is not valid.');

const paginationRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be 1 or more.').toInt(),
  query('limit').optional().isInt({ min: 1 }).withMessage('limit must be 1 or more (maximum 50).').toInt(),
];

const searchRule = query('q')
  .optional()
  .trim()
  .isLength({ max: 80 })
  .withMessage('Search text is too long.');

/**
 * Starts a body() chain that is required on create and optional on update.
 *
 * @param {string} field - Body field path.
 * @param {string} label - Human label for the message.
 * @param {boolean} partial - True for updates (field optional).
 */
function requiredOrOptional(field, label, partial) {
  const chain = body(field);
  return partial ? chain.optional() : chain.exists({ checkFalsy: true }).withMessage(`${label} is required.`).bail();
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

const registerRules = [
  body('name').isString().withMessage('Name is required.').bail().customSanitizer(cleanText)
    .isLength({ min: 2, max: 80 }).withMessage('Name must be 2 to 80 characters.'),
  body('email').isString().withMessage('Email is required.').bail().trim()
    .isEmail().withMessage('Enter a valid email address.')
    .isLength({ max: 254 }).withMessage('Email is too long.')
    .customSanitizer((v) => v.toLowerCase()),
  body('password').isString().withMessage('Password is required.').bail()
    .isLength({ min: 8, max: 72 }).withMessage('Password must be 8 to 72 characters.')
    .custom((v) => Buffer.byteLength(v, 'utf8') <= 72).withMessage('Password is too long.'),
];

const loginRules = [
  body('email').isString().withMessage('Email is required.').bail().trim()
    .isEmail().withMessage('Enter a valid email address.')
    .customSanitizer((v) => v.toLowerCase()),
  body('password').isString().withMessage('Password is required.').bail()
    .isLength({ min: 1, max: 72 }).withMessage('Password is required.'),
];

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const adminListHostsRules = [
  ...paginationRules,
  query('status').optional().isIn([...User.STATUSES, 'deleted']).withMessage('Invalid host status filter.'),
  searchRule,
];

const adminHostStatusRules = [
  idParam('id'),
  body('status').isIn(User.STATUSES).withMessage('Invalid host status.'),
];

const adminHostIdRules = [idParam('id')];

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/**
 * Rules for creating (partial=false) or updating (partial=true) a template.
 * Multipart bracket fields such as themeColors[primary] arrive as a nested
 * object; a JSON string in "themeColors" is also accepted.
 *
 * @param {boolean} partial
 * @returns {Array}
 */
function templateRules(partial) {
  const text = (field, label, max) =>
    requiredOrOptional(field, label, partial)
      .customSanitizer(cleanText)
      .isLength({ min: 1, max })
      .withMessage(`${label} must be 1 to ${max} characters.`);

  const color = (key, label) =>
    body(`themeColors.${key}`)
      .optional()
      .trim()
      .matches(HEX_COLOR)
      .withMessage(`${label} must be a hex color such as #7a1f2b.`);

  return [
    body('sourceTemplateId').optional().isMongoId(),
    body('shared').optional().isBoolean().toBoolean(),
    text('brideName', 'Bride name', 60),
    text('groomName', 'Groom name', 60),
    text('eventTitle', 'Event title', 60),
    text('venue', 'Venue', 160),
    body('eventTime').optional({ values: 'falsy' }).isString().bail().matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    body('mapUrl').optional({ values: 'falsy' }).isString().bail().isLength({ max: 500 }).bail()
      .isURL({ protocols: ['https'], require_protocol: true, disallow_auth: true }).withMessage('Enter an HTTPS map link.'),
    body('message').optional({ values: 'falsy' }).isString().bail().customSanitizer(cleanText).isLength({ max: 160 })
      .withMessage('The message can be up to 160 characters.'),
    body('animation').optional().isIn(Template.ANIMATIONS).withMessage(`Animation must be one of: ${Template.ANIMATIONS.join(', ')}.`),
    body('cardWidth').optional().isInt({ min: 500, max: 2500 }).toInt(),
    body('cardHeight').optional().isInt({ min: 600, max: 2500 }).toInt(),
    requiredOrOptional('eventDate', 'Event date', partial)
      .isISO8601().withMessage('Event date must be a valid date.').toDate(),
    body('rsvpDeadline')
      .optional({ values: 'falsy' })
      .isISO8601().withMessage('RSVP deadline must be a valid date.').toDate(),
    body('fontStyle').optional().isIn(Template.FONT_STYLES)
      .withMessage(`Font style must be one of: ${Template.FONT_STYLES.join(', ')}.`),
    body('themeColors')
      .optional()
      .customSanitizer((value) => {
        if (typeof value !== 'string') return value;
        try {
          return JSON.parse(value);
        } catch (err) {
          return {};
        }
      }),
    color('primary', 'Primary color'),
    color('secondary', 'Secondary color'),
    color('accent', 'Accent color'),
    color('text', 'Text color'),
    color('background', 'Background color'),
  ];
}

const templateIdRules = [idParam('id')];

const aiBackgroundRules = [
  body('model').isIn(['model-1', 'model-4']).withMessage('Choose a model.'),
  body('designPrompt').isString().withMessage('Describe the design you want.').bail().customSanitizer(cleanText)
    .isLength({ min: 5, max: 1000 }).withMessage('Describe the design in 5 to 1000 characters.'),
  body('eventTitle').optional({ values: 'falsy' }).isString().isLength({ max: 60 }).withMessage('Event is too long.'),
  body('textOnly').optional({ values: 'falsy' }).isBoolean().withMessage('textOnly must be true or false.').toBoolean(),
  body('cardWidth').optional({ values: 'falsy' }).isInt({ min: 500, max: 2500 }).withMessage('Card width must be 500 to 2500.'),
  body('cardHeight').optional({ values: 'falsy' }).isInt({ min: 600, max: 2500 }).withMessage('Card height must be 600 to 2500.'),
];

// ---------------------------------------------------------------------------
// Family invitations (host)
// ---------------------------------------------------------------------------

const phoneRule = body('phone')
  .optional({ values: 'falsy' })
  .trim()
  .isLength({ max: 20 }).withMessage('Phone number is too long.')
  .matches(PHONE_PATTERN).withMessage('Phone may contain only digits, spaces, + ( ) and -.');

// How the host describes who is invited: list the members, or enter the total directly (head included).
const invitedRules = [
  body('invitedMode').optional({ values: 'falsy' }).isIn(['members', 'total']).withMessage('Choose how to enter the family: list members or enter a total.'),
  body('invitedTotal').if(body('invitedMode').equals('total'))
    .isInt({ min: 1, max: FamilyInvite.MAX_TOTAL_COUNT }).withMessage(`The total must be a whole number from 1 to ${FamilyInvite.MAX_TOTAL_COUNT}, including the family head.`).toInt(),
  body('invitedMembers').if(body('invitedMode').equals('members')).optional()
    .isArray({ max: FamilyInvite.MAX_MEMBERS }).withMessage(`You can list at most ${FamilyInvite.MAX_MEMBERS} members.`),
  body('invitedMembers.*.name').if(body('invitedMode').equals('members')).isString().bail().customSanitizer(cleanText)
    .isLength({ min: 1, max: 80 }).withMessage('Each member needs a name of up to 80 characters.'),
  body('invitedMembers.*.relation').if(body('invitedMode').equals('members')).optional({ values: 'falsy' })
    .isIn(FamilyInvite.RELATIONS).withMessage('Choose a valid relation.'),
];

const inviteCreateRules = [
  body('familyHeadName').isString().withMessage('Family head name is required.').bail()
    .customSanitizer(cleanText)
    .isLength({ min: 2, max: 120 }).withMessage('Family head name must be 2 to 120 characters.'),
  body('templateId').optional().isMongoId().withMessage('Choose a valid template.'),
  body('aiTemplateId').optional().isMongoId().withMessage('Choose a valid AI invitation.')
    .custom((_, { req }) => !req.body.templateId).withMessage('Choose only one invitation card.'),
  phoneRule,
  ...invitedRules,
];

const inviteUpdateRules = [
  idParam('id'),
  body('familyHeadName').optional().isString().bail()
    .customSanitizer(cleanText)
    .isLength({ min: 2, max: 120 }).withMessage('Family head name must be 2 to 120 characters.'),
  body('templateId').optional().isMongoId().withMessage('Choose a valid template.'),
  phoneRule,
  ...invitedRules,
];

const inviteListRules = [
  ...paginationRules,
  query('status').optional().isIn(FamilyInvite.RSVP_STATUSES)
    .withMessage('status must be pending, confirmed or declined.'),
  query('templateId').optional().isMongoId().withMessage('templateId is not valid.'),
  searchRule,
];

const inviteIdRules = [idParam('id')];

const inviteLockRules = [
  idParam('id'),
  body('isLocked').isBoolean().withMessage('isLocked must be true or false.').toBoolean(),
];

// ---------------------------------------------------------------------------
// Public family-head endpoints
// ---------------------------------------------------------------------------

const tokenRules = [
  param('inviteToken').matches(TOKEN_PATTERN).withMessage('This invitation link is not valid.'),
];

// Conditions deciding which RSVP rules apply. headcountOnly is sanitized to a
// real boolean by the first rule, which always runs before these are read.
const isDeclined = (value, { req }) => req.body.rsvpStatus === 'declined';
const isQuick = (value, { req }) => req.body.rsvpStatus !== 'declined' && req.body.headcountOnly === true;
const isDetailed = (value, { req }) => req.body.rsvpStatus !== 'declined' && req.body.headcountOnly !== true;

const rsvpRules = [
  ...tokenRules,
  body('familyHeadName').optional().isString().bail().customSanitizer(cleanText)
    .isLength({ min: 2, max: 120 }).withMessage('Family head name must be 2 to 120 characters.'),
  body('rsvpStatus').optional().isIn(['confirmed', 'declined'])
    .withMessage('rsvpStatus must be confirmed or declined.'),
  body('headcountOnly').optional().isBoolean().withMessage('headcountOnly must be true or false.').toBoolean(),
  // Quick count mode
  body('totalCount').if(isQuick)
    .isInt({ min: 1, max: FamilyInvite.MAX_TOTAL_COUNT })
    .withMessage(`Total count must be a whole number from 1 to ${FamilyInvite.MAX_TOTAL_COUNT}.`)
    .toInt(),
  // Detailed mode
  body('members').if(isDetailed).optional()
    .isArray({ max: FamilyInvite.MAX_MEMBERS })
    .withMessage(`You can add at most ${FamilyInvite.MAX_MEMBERS} family members.`),
  body('members.*').if(isDetailed).isObject().withMessage('Each family member must have a name and relationship.'),
  body('members.*.name').if(isDetailed)
    .isString().withMessage('Each member needs a name.').bail()
    .customSanitizer(cleanText)
    .isLength({ min: 1, max: 80 }).withMessage('Each member name must be 1 to 80 characters.'),
  body('members.*.relation').if(isDetailed)
    .isIn(FamilyInvite.RELATIONS)
    .withMessage(`Relation must be one of: ${FamilyInvite.RELATIONS.join(', ')}.`),
  body('members.*.kidsCount').if(isDetailed).optional()
    .isInt({ min: 0, max: 20 }).withMessage('Kids count must be a whole number from 0 to 20.')
    .toInt(),
];

module.exports = {
  paginationRules,
  registerRules,
  loginRules,
  adminListHostsRules,
  adminHostStatusRules,
  adminHostIdRules,
  templateRules,
  templateIdRules,
  aiBackgroundRules,
  inviteCreateRules,
  inviteUpdateRules,
  inviteListRules,
  inviteIdRules,
  inviteLockRules,
  tokenRules,
  rsvpRules,
  paginationRules,
  isDeclined, // exported for tests
};
