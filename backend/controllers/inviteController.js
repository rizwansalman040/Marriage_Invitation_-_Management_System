'use strict';

const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { escapeRegex } = require('../utils/sanitize');
const { toInviteDTO } = require('../utils/serializers');
const { makeInviteToken } = require('../utils/inviteToken');
const { ensureCard, attachAiCard } = require('../services/cardService');
const MediaAsset = require('../models/MediaAsset');
const { deleteAsset } = require('../services/uploadService');

const TEMPLATE_SUMMARY = 'eventTitle brideName groomName eventDate rsvpDeadline';

/**
 * Loads one of the host's templates or fails with 404 (never someone else's).
 *
 * @param {*} templateId
 * @param {*} hostId
 * @returns {Promise<object>} Lean template.
 */
async function loadOwnTemplate(templateId, hostId) {
  const template = await Template.findOne({ _id: templateId, host: hostId }).lean();
  if (!template) throw new AppError('Template not found.', 404, { code: 'NOT_FOUND' });
  return template;
}

async function saveUpdatedCard(invite, previousCardId) {
  const newCardId = invite.cardPublicId;
  try {
    await invite.save();
  } catch (error) {
    if (newCardId !== previousCardId) await deleteAsset(newCardId);
    throw error;
  }
  if (newCardId !== previousCardId) await deleteAsset(previousCardId);
}

/**
 * Loads one of the host's invites (as a lean object with its template summary).
 *
 * @param {*} inviteId
 * @param {*} hostId
 * @returns {Promise<object>}
 */
async function loadOwnInviteLean(inviteId, hostId) {
  const invite = await FamilyInvite.findOne({ _id: inviteId, host: hostId })
    .populate({ path: 'template', select: TEMPLATE_SUMMARY })
    .lean();
  if (!invite) throw new AppError('Family invitation not found.', 404, { code: 'NOT_FOUND' });
  return invite;
}

/**
 * GET /api/host/invites - the host's families (each head with members, totals
 * and invite link), newest first.
 * Input: ?page, ?limit (max 50), ?status=pending|confirmed|declined, ?templateId, ?q=head name text.
 * Output: 200 { success, invites, pagination }.
 */
const listInvites = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);

  const filter = { host: req.user.id };
  if (req.query.status) filter.rsvpStatus = req.query.status;
  if (req.query.templateId) filter.template = req.query.templateId;
  if (req.query.q) filter.familyHeadName = new RegExp(escapeRegex(req.query.q), 'i');

  const [items, total] = await Promise.all([
    FamilyInvite.find(filter)
      .populate({ path: 'template', select: TEMPLATE_SUMMARY })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    FamilyInvite.countDocuments(filter),
  ]);

  res.json({ success: true, invites: items.map(toInviteDTO), pagination: pageMeta(total, page, limit) });
});

/**
 * GET /api/host/invites/:id - one family invitation.
 * Output: 200 { success, invite }; 404 when it is not theirs.
 */
const getInvite = asyncHandler(async (req, res) => {
  const invite = await loadOwnInviteLean(req.params.id, req.user.id);
  res.json({ success: true, invite: toInviteDTO(invite) });
});

/** Copies the host's invited-guest choice from a validated body onto an invite (clearing the unused side). */
function applyInvited(invite, body) {
  if (body.invitedMode === 'members') {
    invite.invitedMode = 'members';
    invite.invitedMembers = (body.invitedMembers || []).map((member) => ({ name: member.name, relation: member.relation || 'other' }));
    invite.invitedTotal = undefined;
  } else if (body.invitedMode === 'total') {
    invite.invitedMode = 'total';
    invite.invitedTotal = body.invitedTotal;
    invite.invitedMembers = [];
  }
}

const MAX_TOKEN_ATTEMPTS = 5;

/**
 * POST /api/host/invites - creates a family link and its personalized card.
 * Input: { familyHeadName, templateId?, phone?, invitedMode?: 'members'|'total', invitedMembers?, invitedTotal? }.
 * Output: 201 { success, invite } where invite includes gifUrl, inviteToken and inviteLink
 * (FRONTEND_PUBLIC_URL/invite/<Name_hex>); 404 when the template is not theirs.
 * The token is random; if it ever collides with an existing one a new token is drawn.
 */
const createInvite = asyncHandler(async (req, res) => {
  const { familyHeadName, templateId, phone } = req.body;
  const template = templateId ? await loadOwnTemplate(templateId, req.user.id) : null;
  const aiCard = req.body.aiTemplateId && await MediaAsset.findOne({
    _id: req.body.aiTemplateId, aiMotion: { $exists: true }, state: 'active', format: 'jpg',
  }).lean();
  if (req.body.aiTemplateId && !aiCard) throw new AppError('This AI invitation is no longer available.', 404);

  for (let attempt = 1; attempt <= MAX_TOKEN_ATTEMPTS; attempt += 1) {
    const invite = new FamilyInvite({
      host: req.user.id,
      template: template?._id ?? null,
      familyHeadName,
      inviteToken: makeInviteToken(familyHeadName),
      phone: phone || '',
    });
    applyInvited(invite, req.body);
    if (template) await ensureCard(invite, template); // the card shows the link, so a new token needs a new card
    if (aiCard) await attachAiCard(invite, aiCard);
    try {
      await invite.save();
    } catch (error) {
      if (invite.cardPublicId) await deleteAsset(invite.cardPublicId);
      if (error.code === 11000 && error.keyPattern?.inviteToken && attempt < MAX_TOKEN_ATTEMPTS) continue;
      throw error;
    }
    return res.status(201).json({ success: true, invite: toInviteDTO({ ...invite.toObject(), template }) });
  }
  throw new AppError('A unique family link could not be created. Please try again.', 500, { code: 'TOKEN_COLLISION' });
});

/**
 * PUT /api/host/invites/:id - edits head name, phone, template and/or the invited guests. The link never changes.
 * The card is rebuilt only when the head name or the template changed.
 * Input: params.id, body { familyHeadName?, templateId?, phone? }.
 * Output: 200 { success, invite, cardRegenerated }.
 */
const updateInvite = asyncHandler(async (req, res) => {
  const invite = await FamilyInvite.findOne({ _id: req.params.id, host: req.user.id });
  if (!invite) throw new AppError('Family invitation not found.', 404, { code: 'NOT_FOUND' });

  const { familyHeadName, templateId, phone } = req.body;
  const previousCardId = invite.cardPublicId;
  if (familyHeadName !== undefined) invite.familyHeadName = familyHeadName;
  if (phone !== undefined) invite.phone = phone || '';
  applyInvited(invite, req.body); // the link (inviteToken) is immutable, so a shared link keeps working
  const selected = templateId || invite.template;
  const template = selected ? await loadOwnTemplate(selected, req.user.id) : null;
  if (templateId) invite.template = template._id;

  const cardRegenerated = template && (familyHeadName !== undefined || templateId !== undefined)
    ? await ensureCard(invite, template)
    : false;
  await saveUpdatedCard(invite, previousCardId);

  res.json({ success: true, invite: toInviteDTO({ ...invite.toObject(), template }), cardRegenerated });
});

/**
 * DELETE /api/host/invites/:id - deletes a family invitation (its link stops working).
 * Output: 200 { success, message }; 404 when it is not theirs.
 */
const deleteInvite = asyncHandler(async (req, res) => {
  const invite = await FamilyInvite.findOneAndDelete({ _id: req.params.id, host: req.user.id })
    .select('cardPublicId').lean();
  if (!invite) throw new AppError('Family invitation not found.', 404, { code: 'NOT_FOUND' });
  if (invite.cardPublicId) await deleteAsset(invite.cardPublicId);
  res.json({ success: true, message: 'Family invitation deleted.' });
});

/**
 * POST /api/host/invites/:id/regenerate-card - force-rebuilds the card from the
 * current template and head name (e.g. after changing the look).
 * Output: 200 { success, invite }; 404 when it is not theirs.
 */
const regenerateCard = asyncHandler(async (req, res) => {
  const invite = await FamilyInvite.findOne({ _id: req.params.id, host: req.user.id });
  if (!invite) throw new AppError('Family invitation not found.', 404, { code: 'NOT_FOUND' });

  if (!invite.template) throw new AppError("This link has no card.", 400);
  const template = await loadOwnTemplate(invite.template, req.user.id);
  const previousCardId = invite.cardPublicId;
  await ensureCard(invite, template, { force: true });
  await saveUpdatedCard(invite, previousCardId);

  res.json({ success: true, invite: toInviteDTO({ ...invite.toObject(), template }) });
});

/**
 * PATCH /api/host/invites/:id/lock - locks or unlocks a family's RSVP editing.
 * Input: params.id, body { isLocked: boolean }.
 * Output: 200 { success, invite }; 404 when it is not theirs.
 */
const setLock = asyncHandler(async (req, res) => {
  const invite = await FamilyInvite.findOneAndUpdate(
    { _id: req.params.id, host: req.user.id },
    { $set: { isLocked: req.body.isLocked } },
    { new: true }
  )
    .populate({ path: 'template', select: TEMPLATE_SUMMARY })
    .lean();
  if (!invite) throw new AppError('Family invitation not found.', 404, { code: 'NOT_FOUND' });
  res.json({ success: true, invite: toInviteDTO(invite) });
});

module.exports = { listInvites, getInvite, createInvite, updateInvite, deleteInvite, regenerateCard, setLock };
