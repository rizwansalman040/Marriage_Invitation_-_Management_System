'use strict';

/**
 * PUBLIC controllers for family heads (no login). The invite token is the only
 * credential. Responses never include the host, other families, or any internal id.
 */

const FamilyInvite = require('../models/FamilyInvite');
const Template = require('../models/Template');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const TEMPLATE_PUBLIC_FIELDS =
  'brideName groomName eventTitle eventDate eventTime venue mapUrl themeColors fontStyle rsvpDeadline';

async function assertAvailable(invite) {
  if (!invite || !await User.exists({ _id: invite.host, role: 'host', deletedAt: null })) {
    throw new AppError('This invitation was not found.', 404, { code: 'NOT_FOUND' });
  }
}

/**
 * Shapes the current RSVP for the public page.
 *
 * @param {object} invite - Lean invite.
 * @returns {{status: string, mode: string, totalCount: number, members: Array, attendingCount: number}}
 */
function toRsvpDTO(invite) {
  return {
    status: invite.rsvpStatus,
    mode: invite.rsvpMode,
    totalCount: invite.totalCount || 0,
    members: (invite.members || []).map((m) => ({ name: m.name, relation: m.relation, kidsCount: m.kidsCount || 0 })),
    attendingCount: FamilyInvite.countAttending(invite),
  };
}

/** What the host invited for this family (null for invitations created before the host entered it). */
function toInvitedDTO(invite) {
  const count = FamilyInvite.countInvited(invite);
  if (count === null) return null;
  return {
    mode: invite.invitedMode,
    count,
    members: invite.invitedMode === 'members' ? (invite.invitedMembers || []).map((m) => ({ name: m.name, relation: m.relation || 'other' })) : [],
  };
}

/**
 * GET /api/invites/public/:inviteToken - what the family head's page needs.
 * Input: params.inviteToken. Output: 200 { success, invite: { familyHeadName,
 * gifUrl, isLocked, isPastDeadline, canEdit, rsvp }, event: { brideName, groomName,
 * eventTitle, eventDate, venue, themeColors, fontStyle, rsvpDeadline } }; 404 for
 * an unknown token.
 */
const getPublicInvite = asyncHandler(async (req, res) => {
  const invite = await FamilyInvite.findOne({ inviteToken: req.params.inviteToken })
    .select('familyHeadName gifUrl rsvpMode rsvpStatus totalCount members isLocked template host invitedMode invitedTotal invitedMembers')
    .populate({ path: 'template', select: TEMPLATE_PUBLIC_FIELDS })
    .lean();
  await assertAvailable(invite);

  const isPastDeadline = Template.isPastDeadline(invite.template);
  const { template } = invite;

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    invite: {
      familyHeadName: invite.familyHeadName,
      gifUrl: invite.gifUrl,
      isLocked: Boolean(invite.isLocked),
      isPastDeadline,
      canEdit: !invite.isLocked && !isPastDeadline,
      invited: toInvitedDTO(invite),
      rsvp: toRsvpDTO(invite),
    },
    event: template ? {
      brideName: template.brideName,
      groomName: template.groomName,
      eventTitle: template.eventTitle,
      eventDate: template.eventDate,
      eventTime: template.eventTime || '',
      venue: template.venue,
      mapUrl: template.mapUrl || '',
      themeColors: template.themeColors,
      fontStyle: template.fontStyle,
      rsvpDeadline: template.rsvpDeadline || null,
    } : {},
  });
});

/**
 * POST /api/invites/public/:inviteToken/rsvp - saves the family's answer.
 *
 * Input (one of three shapes):
 *   not attending: { rsvpStatus: "declined" }
 *   quick count:   { headcountOnly: true, totalCount: 1..200 }   (includes the head)
 *   detailed:      { members: [{ name, relation, kidsCount? }] } (max 50)
 * Output: 200 { success, message, rsvp }. 403 when the invite is locked or the
 * deadline passed; 400 when the total would exceed 200 guests; 404 for an unknown token.
 */
const submitRsvp = asyncHandler(async (req, res) => {
  const { inviteToken } = req.params;

  const invite = await FamilyInvite.findOne({ inviteToken })
    .select('isLocked template host')
    .populate({ path: 'template', select: 'rsvpDeadline' })
    .lean();
  await assertAvailable(invite);

  if (invite.isLocked) {
    throw new AppError('The host has locked this RSVP, so it can no longer be changed.', 403, { code: 'RSVP_LOCKED' });
  }
  if (Template.isPastDeadline(invite.template)) {
    throw new AppError('The RSVP deadline has passed.', 403, { code: 'RSVP_CLOSED' });
  }

  const body = req.body || {};
  let update;
  if (body.rsvpStatus === 'declined') {
    update = { rsvpStatus: 'declined', rsvpMode: 'detailed', totalCount: 0, members: [] };
  } else if (body.headcountOnly === true) {
    update = { rsvpStatus: 'confirmed', rsvpMode: 'quick', totalCount: body.totalCount, members: [] };
  } else {
    const members = (Array.isArray(body.members) ? body.members : []).map((m) => ({
      name: m.name,
      relation: m.relation,
      kidsCount: m.kidsCount || 0,
    }));
    update = { rsvpStatus: 'confirmed', rsvpMode: 'detailed', totalCount: 0, members };
  }

  const attending = FamilyInvite.countAttending(update);
  if (body.familyHeadName !== undefined) update.familyHeadName = body.familyHeadName;
  if (attending > FamilyInvite.MAX_TOTAL_COUNT) {
    throw new AppError(`The total number of guests cannot exceed ${FamilyInvite.MAX_TOTAL_COUNT}.`, 400, {
      code: 'TOO_MANY_GUESTS',
    });
  }

  // The isLocked filter makes the write atomic: if the host locks the invite
  // between the check above and this write, nothing is saved.
  const saved = await FamilyInvite.findOneAndUpdate(
    { inviteToken, isLocked: false },
    { $set: { ...update, respondedAt: new Date() }, $inc: { __v: 1 } },
    { new: true, runValidators: true }
  )
    .select('familyHeadName rsvpMode rsvpStatus totalCount members')
    .lean();
  if (!saved) {
    throw new AppError('The host has locked this RSVP, so it can no longer be changed.', 403, { code: 'RSVP_LOCKED' });
  }

  const message =
    saved.rsvpStatus === 'declined'
      ? 'Thank you for letting us know. You will be missed.'
      : 'Thank you! Your RSVP has been saved.';
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, message, familyHeadName: saved.familyHeadName, rsvp: toRsvpDTO(saved) });
});

module.exports = { getPublicInvite, submitRsvp };
