'use strict';

const env = require('../config/env');
const FamilyInvite = require('../models/FamilyInvite');

/**
 * Public shape of a user (never includes the password hash).
 *
 * @param {object} user - Mongoose document or lean object.
 * @returns {{_id: *, name: string, email: string, role: string, status: string, createdAt: Date}}
 */
function toUserDTO(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
  };
}

/**
 * Shape of a template returned to its owner (omits host id and storage id).
 *
 * @param {object} t - Mongoose document or lean object.
 * @returns {object}
 */
function toTemplateDTO(t) {
  const colors = t.themeColors && typeof t.themeColors.toObject === 'function' ? t.themeColors.toObject() : t.themeColors;
  return {
    _id: t._id,
    shared: Boolean(t.shared),
    brideName: t.brideName,
    groomName: t.groomName,
    eventTitle: t.eventTitle,
    eventDate: t.eventDate,
    venue: t.venue,
    eventTime: t.eventTime || '',
    mapUrl: t.mapUrl || '',
    message: t.message || '',
    animation: t.animation || 'none',
    cardWidth: t.cardWidth,
    cardHeight: t.cardHeight,
    layers: t.layers ?? null,
    themeColors: colors,
    fontStyle: t.fontStyle,
    baseAssetUrl: t.baseAssetUrl,
    rsvpDeadline: t.rsvpDeadline || null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Builds the shareable link a family head opens from WhatsApp.
 *
 * @param {string} token - The invite token.
 * @returns {string} FRONTEND_PUBLIC_URL + /invite/<token>
 */
function buildInviteLink(token) {
  return `${env.FRONTEND_PUBLIC_URL}/invite/${token}`;
}

/**
 * Shape of a family invitation as the host sees it (includes the link, the
 * members and the computed attendingCount).
 *
 * @param {object} invite - Mongoose document or lean object (template may be populated).
 * @returns {object}
 */
function toInviteDTO(invite) {
  return {
    _id: invite._id,
    familyHeadName: invite.familyHeadName,
    phone: invite.phone || '',
    template: invite.template,
    inviteToken: invite.inviteToken,
    inviteLink: buildInviteLink(invite.inviteToken),
    gifUrl: invite.gifUrl,
    hasStoredCard: Boolean(invite.cardPublicId),
    rsvpMode: invite.rsvpMode,
    rsvpStatus: invite.rsvpStatus,
    totalCount: invite.totalCount || 0,
    members: (invite.members || []).map((m) => ({ name: m.name, relation: m.relation, kidsCount: m.kidsCount || 0 })),
    invitedMode: invite.invitedMode || null,
    invitedMembers: (invite.invitedMembers || []).map((m) => ({ name: m.name, relation: m.relation || 'other' })),
    invitedTotal: invite.invitedTotal || null,
    invitedCount: FamilyInvite.countInvited(invite), // what the host invited (null when never entered)
    attendingCount: FamilyInvite.countAttending(invite), // confirmed attending (after the family's RSVP)
    isLocked: Boolean(invite.isLocked),
    respondedAt: invite.respondedAt || null,
    createdAt: invite.createdAt,
    updatedAt: invite.updatedAt,
  };
}

module.exports = { toUserDTO, toTemplateDTO, toInviteDTO, buildInviteLink };
