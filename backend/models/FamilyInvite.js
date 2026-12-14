'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');

const RELATIONS = Object.freeze(['spouse', 'son', 'daughter', 'daughter-in-law', 'kid', 'other']);
const RSVP_MODES = Object.freeze(['detailed', 'quick']);
const RSVP_STATUSES = Object.freeze(['pending', 'confirmed', 'declined']);

const MAX_MEMBERS = 50;
const MAX_TOTAL_COUNT = 200;

const memberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    relation: { type: String, enum: RELATIONS, required: true },
    kidsCount: { type: Number, default: 0, min: 0, max: 20 },
  },
  { _id: false }
);

// Who the host invited. Different from the RSVP answer: invited = the host's plan, confirmed = what the family replied.
const INVITED_MODES = Object.freeze(['members', 'total']);
const invitedMemberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    relation: { type: String, enum: RELATIONS, default: 'other' },
  },
  { _id: false }
);

const familyInviteSchema = new mongoose.Schema(
  {
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    template: { type: mongoose.Schema.Types.ObjectId, ref: 'Template', default: null },
    familyHeadName: { type: String, required: [true, 'Family head name is required.'], trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    inviteToken: {
      type: String,
      required: true,
      unique: true, // creates the unique index used by the public endpoints
      immutable: true,
      default: () => crypto.randomBytes(24).toString('hex'),
    },
    // Invited guests (host's list). Not set on invitations created before this field existed.
    invitedMode: { type: String, enum: INVITED_MODES },
    invitedTotal: { type: Number, min: 1, max: MAX_TOTAL_COUNT }, // 'total' mode, includes the family head
    invitedMembers: {
      type: [invitedMemberSchema],
      default: [],
      validate: { validator: (list) => list.length <= MAX_MEMBERS, message: `A family can have at most ${MAX_MEMBERS} members.` },
    },
    gifUrl: { type: String, default: '' },
    cardPublicId: { type: String, default: '' },
    // Hash of the inputs used to build gifUrl, so the card is regenerated only
    // when the head name or the template (or its look) actually changed.
    cardFingerprint: { type: String, default: '' },
    rsvpMode: { type: String, enum: RSVP_MODES, default: 'detailed' },
    rsvpStatus: { type: String, enum: RSVP_STATUSES, default: 'pending' },
    totalCount: { type: Number, default: 0, min: 0, max: MAX_TOTAL_COUNT },
    members: {
      type: [memberSchema],
      default: [],
      validate: {
        validator: (list) => list.length <= MAX_MEMBERS,
        message: `A family can have at most ${MAX_MEMBERS} members.`,
      },
    },
    isLocked: { type: Boolean, default: false },
    respondedAt: { type: Date },
  },
  { timestamps: true, optimisticConcurrency: true }
);

// Host dashboard list (paginated, newest first); "host" is the prefix so this
// also serves every "find by host" query.
familyInviteSchema.index({ host: 1, createdAt: -1 });
// Dashboard summary counts by RSVP status.
familyInviteSchema.index({ host: 1, rsvpStatus: 1 });
// Finding the invites that use a template.
familyInviteSchema.index({ template: 1 });

// ---------------------------------------------------------------------------
// THE HEADCOUNT RULE (single source of truth)
//
//   declined or not yet answered ........ 0
//   quick count mode (confirmed) ........ totalCount (already includes the head)
//   detailed mode (confirmed) ........... 1 (head) + members + sum(kidsCount)
//
// countAttending() is the JavaScript form; attendingCountExpr is the identical
// rule as a MongoDB aggregation expression, so counts can be computed inside
// the database (the admin never receives family documents). If you change one,
// change the other, right here.
// ---------------------------------------------------------------------------

/**
 * Computes how many people an invite brings, using the headcount rule above.
 * Works on Mongoose documents and lean objects.
 *
 * @param {{rsvpStatus?: string, rsvpMode?: string, totalCount?: number, members?: Array<{kidsCount?: number}>}} invite
 * @returns {number} Number of attending guests (0 when declined or pending).
 */
function countAttending(invite) {
  if (!invite || invite.rsvpStatus !== 'confirmed') return 0;
  if (invite.rsvpMode === 'quick') return Math.max(0, Number(invite.totalCount) || 0);
  const members = Array.isArray(invite.members) ? invite.members : [];
  const kids = members.reduce((sum, member) => sum + (Number(member.kidsCount) || 0), 0);
  return 1 + members.length + kids;
}

/**
 * How many people the host invited from this family (the family head counts once).
 * 'members' mode: head + listed members. 'total' mode: the entered total. Older invitations: null (not set).
 *
 * @param {{invitedMode?: string, invitedTotal?: number, invitedMembers?: Array}} invite
 * @returns {number|null}
 */
function countInvited(invite) {
  if (!invite) return null;
  if (invite.invitedMode === 'members') return 1 + (Array.isArray(invite.invitedMembers) ? invite.invitedMembers.length : 0);
  if (invite.invitedMode === 'total') return Math.max(1, Number(invite.invitedTotal) || 1);
  return null;
}

/** The invited-count rule as an aggregation expression (0 when the invited count was never set). */
const invitedCountExpr = Object.freeze({
  $switch: {
    branches: [
      { case: { $eq: ['$invitedMode', 'members'] }, then: { $add: [1, { $size: { $ifNull: ['$invitedMembers', []] } }] } },
      { case: { $eq: ['$invitedMode', 'total'] }, then: { $ifNull: ['$invitedTotal', 1] } },
    ],
    default: 0,
  },
});

/** The same rule as an aggregation expression, usable inside $group/$project. */
const attendingCountExpr = Object.freeze({
  $switch: {
    branches: [
      { case: { $ne: ['$rsvpStatus', 'confirmed'] }, then: 0 },
      { case: { $eq: ['$rsvpMode', 'quick'] }, then: { $ifNull: ['$totalCount', 0] } },
    ],
    default: {
      $add: [
        1,
        { $size: { $ifNull: ['$members', []] } },
        {
          $reduce: {
            input: { $ifNull: ['$members', []] },
            initialValue: 0,
            in: { $add: ['$$value', { $ifNull: ['$$this.kidsCount', 0] }] },
          },
        },
      ],
    },
  },
});

/**
 * Instance helper: how many guests this invite brings.
 *
 * @returns {number} Attending guest count for this invite.
 */
familyInviteSchema.methods.attendingCount = function attendingCount() {
  return countAttending(this);
};

const FamilyInvite = mongoose.model('FamilyInvite', familyInviteSchema);

FamilyInvite.countAttending = countAttending;
FamilyInvite.countInvited = countInvited;
FamilyInvite.invitedCountExpr = invitedCountExpr;
FamilyInvite.INVITED_MODES = INVITED_MODES;
FamilyInvite.attendingCountExpr = attendingCountExpr;
FamilyInvite.RELATIONS = RELATIONS;
FamilyInvite.RSVP_MODES = RSVP_MODES;
FamilyInvite.RSVP_STATUSES = RSVP_STATUSES;
FamilyInvite.MAX_MEMBERS = MAX_MEMBERS;
FamilyInvite.MAX_TOTAL_COUNT = MAX_TOTAL_COUNT;

module.exports = FamilyInvite;
