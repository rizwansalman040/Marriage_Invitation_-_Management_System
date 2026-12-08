'use strict';

const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const asyncHandler = require('../utils/asyncHandler');
const { csvRow } = require('../utils/csv');

const countWhere = (status) => ({ $sum: { $cond: [{ $eq: ['$rsvpStatus', status] }, 1, 0] } });

/**
 * GET /api/host/dashboard - live summary for the host's banner.
 * Input: none. Output: 200 { success, summary: { totalFamilies, responded, pending,
 * confirmedFamilies, declinedFamilies, totalConfirmedGuests } }.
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
    },
  });
});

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
      'Family Total Guests',
    ])
  );

  const cursor = FamilyInvite.find({ host: req.user.id }).sort({ familyHeadName: 1 }).lean().cursor();
  try {
    // eslint-disable-next-line no-restricted-syntax
    for await (const invite of cursor) {
      const event = eventByTemplate.get(String(invite.template)) || '';
      const total = FamilyInvite.countAttending(invite);
      const base = [invite.familyHeadName, event, invite.rsvpStatus];

      if (invite.rsvpStatus === 'confirmed' && invite.rsvpMode === 'quick') {
        res.write(csvRow([...base, 'Quick count', '', '', '', total]));
      } else {
        res.write(csvRow([...base, 'Head', invite.familyHeadName, 'head', '', total]));
        (invite.members || []).forEach((m) => {
          res.write(csvRow([...base, 'Member', m.name, m.relation, m.kidsCount || 0, '']));
        });
      }
    }
  } catch (err) {
    // Headers are already sent, so the best we can do is end the stream.
    // eslint-disable-next-line no-console
    console.error('[export] stream failed:', err.message);
  }
  res.end();
});

module.exports = { getSummary, exportCsv };
