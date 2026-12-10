'use strict';

/**
 * ADMIN controllers. STRICT PRIVACY RULE: nothing here reads or returns family
 * head names, member names, phones, tokens or any family detail. Per-host totals
 * come from a MongoDB aggregation that emits only numbers, so family documents
 * never pass through this code.
 */

const User = require('../models/User');
const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { escapeRegex } = require('../utils/sanitize');
const { deleteAsset } = require('../services/uploadService');
const HiddenMedia = require('../models/HiddenMedia');
const { importExistingMedia } = require('../services/mediaLibrary');

/**
 * GET /api/admin/hosts - paginated list of hosts.
 * Input: ?page, ?limit (max 50), ?status=pending|approved|blocked, ?q=name/email text.
 * Output: 200 { success, hosts: [{ _id, name, email, status, createdAt, inviteCount,
 * participantCount }], pagination }.
 */
const listHosts = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);

  const isTrash = req.query.status === 'deleted';
  const filter = { role: 'host', deletedAt: isTrash ? { $ne: null } : null };
  if (req.query.status && !isTrash) filter.status = req.query.status;
  if (req.query.q) {
    const pattern = new RegExp(escapeRegex(req.query.q), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [hosts, total] = await Promise.all([
    User.find(filter).select('name email status createdAt deletedAt').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  // Numbers only: invites per host and attending guests per host.
  const counts = hosts.length
    ? await FamilyInvite.aggregate([
        { $match: { host: { $in: hosts.map((h) => h._id) } } },
        {
          $group: {
            _id: '$host',
            inviteCount: { $sum: 1 },
            participantCount: { $sum: FamilyInvite.attendingCountExpr },
          },
        },
      ])
    : [];
  const byHost = new Map(counts.map((c) => [String(c._id), c]));

  res.json({
    success: true,
    hosts: hosts.map((h) => {
      const c = byHost.get(String(h._id));
      return {
        _id: h._id,
        name: h.name,
        email: h.email,
        status: h.deletedAt ? 'deleted' : h.status,
        createdAt: h.createdAt,
        inviteCount: c ? c.inviteCount : 0,
        participantCount: c ? c.participantCount : 0,
      };
    }),
    pagination: pageMeta(total, page, limit),
  });
});

/**
 * PATCH /api/admin/hosts/:id/status - approve, block or return a host to pending.
 * Input: params.id, body { status }. Only role "host" accounts can be changed.
 * Output: 200 { success, host: { _id, name, email, status } }; 404 if not a host.
 */
const setHostStatus = asyncHandler(async (req, res) => {
  const host = await User.findOneAndUpdate(
    { _id: req.params.id, role: 'host', deletedAt: null },
    { $set: { status: req.body.status } },
    { new: true, runValidators: true }
  )
    .select('name email status')
    .lean();
  if (!host) throw new AppError('Host not found.', 404, { code: 'NOT_FOUND' });
  res.json({ success: true, host });
});

/**
 * DELETE /api/admin/hosts/:id - deletes a host together with their templates,
 * family invitations and uploaded images.
 * Input: params.id. Output: 200 { success, message }; 404 if not a host.
 */
const trashHost = asyncHandler(async (req, res) => {
  const result = await User.updateOne(
    { _id: req.params.id, role: 'host', deletedAt: null },
    { $set: { deletedAt: new Date() } }
  );
  if (!result.matchedCount) throw new AppError('Active host not found.', 404, { code: 'NOT_FOUND' });
  res.json({ success: true, message: 'Host moved to trash.' });
});

const deleteHost = asyncHandler(async (req, res) => {
  const host = await User.findOne({ _id: req.params.id, role: 'host', deletedAt: { $ne: null } }).select('_id').lean();
  if (!host) throw new AppError('Host not found.', 404, { code: 'NOT_FOUND' });

  const cards = await FamilyInvite.distinct('cardPublicId', { host: host._id });

  await importExistingMedia();
  await FamilyInvite.deleteMany({ host: host._id });
  await Template.deleteMany({ host: host._id });
  await HiddenMedia.deleteMany({ user: host._id });
  await User.deleteOne({ _id: host._id });

  // Best-effort cleanup of the images in Cloudinary (never fails the request).
  await Promise.allSettled(cards.map(deleteAsset));

  res.json({ success: true, message: 'Host and all of their data were deleted.' });
});

const getSummary = asyncHandler(async (req, res) => {
  const [users, pending, blocked, [totals]] = await Promise.all([
    User.countDocuments({ deletedAt: null }),
    User.countDocuments({ role: 'host', status: 'pending', deletedAt: null }),
    User.countDocuments({ role: 'host', status: 'blocked', deletedAt: null }),
    FamilyInvite.aggregate([
      { $lookup: { from: User.collection.name, localField: 'host', foreignField: '_id', as: 'owner' } },
      { $match: { owner: { $elemMatch: { role: 'host', deletedAt: null } } } },
      { $group: { _id: null, invitations: { $sum: 1 }, guests: { $sum: FamilyInvite.attendingCountExpr } } },
    ]),
  ]);
  res.json({ success: true, summary: { users, pending, blocked, invitations: totals?.invitations || 0, guests: totals?.guests || 0 } });
});

const listInvitations = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const [invitations, total] = await Promise.all([
    FamilyInvite.find().select('host template createdAt')
      .populate('host', 'name email').populate('template', 'eventTitle eventDate')
      .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    FamilyInvite.countDocuments(),
  ]);
  res.json({ success: true, invitations, pagination: pageMeta(total, page, limit) });
});

const removeInvitation = asyncHandler(async (req, res) => {
  const removed = await FamilyInvite.findByIdAndDelete(req.params.id).select('cardPublicId').lean();
  if (!removed) throw new AppError('Invitation not found.', 404, { code: 'NOT_FOUND' });
  await deleteAsset(removed.cardPublicId);
  res.json({ success: true, message: 'Invitation removed.' });
});

module.exports = { listHosts, setHostStatus, trashHost, deleteHost, getSummary, listInvitations, removeInvitation };
