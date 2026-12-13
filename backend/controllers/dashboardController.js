'use strict';

const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const asyncHandler = require('../utils/asyncHandler');
const { csvRow } = require('../utils/csv');
const { buildInviteLink } = require('../utils/serializers');

const countWhere = (status) => ({ $sum: { $cond: [{ $eq: ['$rsvpStatus', status] }, 1, 0] } });

/**
 * GET /api/host/dashboard - live summary for the host's banner.
 * Input: none. Output: 200 { success, summary: { totalFamilies, responded, pending,
 * confirmedFamilies, declinedFamilies, totalConfirmedGuests, totalInvitedGuests,
 * familiesWithoutInvitedCount } }. Invited = the host's list; confirmed = what families replied.
 * "responded" = confirmed + declined. Guest totals use the single headcount rule
 * in the FamilyInvite model.
 */
const getSummary = asyncHandler(async (req, res) => {
  const [row] = await FamilyInvite.aggregate([
    { $match: { host: req.user.id } },
    {
      $group: {
        _id: null,
        totalFamilies: { $sum: 1 },
        confirmedFamilies: countWhere('confirmed'),
        declinedFamilies: countWhere('declined'),
        pendingFamilies: countWhere('pending'),
        totalConfirmedGuests: { $sum: FamilyInvite.attendingCountExpr },
        totalInvitedGuests: { $sum: FamilyInvite.invitedCountExpr },
        familiesWithoutInvitedCount: { $sum: { $cond: [{ $in: ['$invitedMode', ['members', 'total']] }, 0, 1] } },
      },
    },
  ]);

  const data = row || {};
  res.json({
    success: true,
    summary: {
      totalFamilies: data.totalFamilies || 0,
      responded: (data.confirmedFamilies || 0) + (data.declinedFamilies || 0),
      pending: data.pendingFamilies || 0,
      confirmedFamilies: data.confirmedFamilies || 0,
      declinedFamilies: data.declinedFamilies || 0,
      totalConfirmedGuests: data.totalConfirmedGuests || 0,
      totalInvitedGuests: data.totalInvitedGuests || 0,
      familiesWithoutInvitedCount: data.familiesWithoutInvitedCount || 0,
    },
  });
});

/**
 * The CSV rows for one family: a "Head" row (or one "Quick count" row), then the confirmed members.
 * Families that have not confirmed list the members the host invited, as "Invited member" rows.
 * Columns: head, event, status, row type, name, relation, kids, confirmed total, invite link, invited total.
 */
function csvRowsForInvite(invite, event) {
  const total = FamilyInvite.countAttending(invite);
  const base = [invite.familyHeadName, event, invite.rsvpStatus];
  const invited = FamilyInvite.countInvited(invite);
  const link = buildInviteLink(invite.inviteToken);
  const rows = [];
  if (invite.rsvpStatus === 'confirmed' && invite.rsvpMode === 'quick') {
    rows.push([...base, 'Quick count', '', '', '', total, link, invited ?? '']);
    return rows;
  }
  rows.push([...base, 'Head', invite.familyHeadName, 'head', '', total, link, invited ?? '']);
  (invite.members || []).forEach((m) => rows.push([...base, 'Member', m.name, m.relation, m.kidsCount || 0, '', '', '']));
  if (invite.rsvpStatus !== 'confirmed' && invite.invitedMode === 'members') {
    (invite.invitedMembers || []).forEach((m) => rows.push([...base, 'Invited member', m.name, m.relation || 'other', '', '', '', '']));
  }
  return rows;
}

/**
 * GET /api/host/export.csv - the grouped guest list as a CSV download.
 * One block per family: a "Head" row, then one row per member (or a single
 * "Quick count" row). Streams from a database cursor, so large lists stay cheap.
 * Input: none. Output: 200 text/csv attachment (UTF-8 with BOM so Excel shows
 * Urdu and accented names correctly).
 */
const exportCsv = asyncHandler(async (req, res) => {
  const templates = await Template.find({ host: req.user.id }).select('eventTitle').lean();
  const eventByTemplate = new Map(templates.map((t) => [String(t._id), t.eventTitle]));

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="guest-list-${stamp}.csv"`);
  res.setHeader('Cache-Control', 'no-store');

  res.write('\uFEFF');
  res.write(
    csvRow([
      'Family Head',
      'Event',
      'RSVP Status',
      'Row Type',
      'Name',
      'Relation',
      'Kids Count',
      'Family Total Guests', // confirmed attending (0 until the family replies)
      // Added after the original columns, so workbooks that refer to the first eight keep working.
      'Invite Link',
      'Invited Guests', // what the host invited (blank when never entered)
    ])
  );

  const cursor = FamilyInvite.find({ host: req.user.id }).sort({ familyHeadName: 1 }).lean().cursor();
  try {
    // eslint-disable-next-line no-restricted-syntax
    for await (const invite of cursor) {
      const event = eventByTemplate.get(String(invite.template)) || '';
      csvRowsForInvite(invite, event).forEach((row) => res.write(csvRow(row)));
    }
  } catch (err) {
    // A terminated response lets the client report a failed download.
    res.destroy(err);
    return;
  }
  res.end();
});

module.exports = { getSummary, exportCsv, csvRowsForInvite };
