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

/**
 * GET /api/admin/hosts - paginated list of hosts.
 * Input: ?page, ?limit (max 50), ?status=pending|approved|blocked, ?q=name/email text.
 * Output: 200 { success, hosts: [{ _id, name, email, status, createdAt, inviteCount,
 * participantCount }], pagination }.
 */
const listHosts = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);

  const filter = { role: 'host' };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.q) {
    const pattern = new RegExp(escapeRegex(req.query.q), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [hosts, total] = await Promise.all([
    User.find(filter).select('name email status createdAt').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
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
        status: h.status,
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
    { _id: req.params.id, role: 'host' },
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
const deleteHost = asyncHandler(async (req, res) => {
  const host = await User.findOne({ _id: req.params.id, role: 'host' }).select('_id').lean();
  if (!host) throw new AppError('Host not found.', 404, { code: 'NOT_FOUND' });

  const templates = await Template.find({ host: host._id }).select('basePublicId').lean();

  await FamilyInvite.deleteMany({ host: host._id });
  await Template.deleteMany({ host: host._id });
  await User.deleteOne({ _id: host._id });

  // Best-effort cleanup of the images in Cloudinary (never fails the request).
  await Promise.allSettled(templates.map((t) => deleteAsset(t.basePublicId)));

  res.json({ success: true, message: 'Host and all of their data were deleted.' });
});

module.exports = { listHosts, setHostStatus, deleteHost };
