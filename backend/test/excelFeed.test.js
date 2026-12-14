'use strict';

// End to end over real HTTP: the host creates the Excel connection (what the dashboard button calls), then
// "Excel" reads the CSV feed with HTTP Basic credentials. Only the database models are replaced.
const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');
const express = require('express');

require.cache[require.resolve('../config/env')] = { loaded: true, exports: { FRONTEND_PUBLIC_URL: 'https://invite.example.test' } };
const User = require('../models/User');
const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');

const host = { _id: 'host-1', role: 'host', status: 'approved', deletedAt: null };
User.exists = async ({ _id }) => _id === host._id && Boolean(host.excelFeedHash);
User.updateOne = async ({ _id }, update) => {
  if (_id !== host._id) return { matchedCount: 0 };
  if (update.$set) Object.assign(host, update.$set);
  if (update.$unset) delete host.excelFeedHash;
  return { matchedCount: 1 };
};
User.findOne = (filter) => ({ select: () => ({ lean: async () => (Object.entries(filter).every(([key, value]) => host[key] === value) ? host : null) }) });
Template.find = (filter) => ({ select: () => ({ lean: async () => (filter.host === host._id ? [{ _id: 't1', eventTitle: 'Barat' }] : []) }) });

const families = [
  { familyHeadName: 'Mr King', template: 't1', inviteToken: 'Mr_King_a7f29c8e41b05d93', rsvpStatus: 'confirmed', rsvpMode: 'detailed', members: [{ name: 'Sara', relation: 'daughter', kidsCount: 1 }], invitedMode: 'members', invitedMembers: [{ name: 'Sara' }, { name: 'Omar' }] },
  { familyHeadName: 'Mrs Khan, "Aunty" & Family', template: 't1', inviteToken: 'Mrs_Khan_0123456789abcdef', rsvpStatus: 'confirmed', rsvpMode: 'quick', totalCount: 4, members: [], invitedMode: 'total', invitedTotal: 6 },
  { familyHeadName: 'Mr Sheru', template: 't1', inviteToken: 'Mr_Sheru-3fa91c2d7b40', rsvpStatus: 'pending', rsvpMode: 'detailed', members: [] },
  { familyHeadName: '=HYPERLINK("http://evil","x")', template: 'missing', inviteToken: 'family_00112233445566ff', rsvpStatus: 'pending', rsvpMode: 'detailed', members: [], invitedMode: 'members', invitedMembers: [{ name: '+cmd|calc' }] },
  { familyHeadName: 'Mr Ali', template: 't1', inviteToken: 'Mr_Ali_1111111111111111', rsvpStatus: 'declined', rsvpMode: 'detailed', members: [], invitedMode: 'total', invitedTotal: 2 },
];
FamilyInvite.find = (filter) => ({ sort: () => ({ lean: () => ({ cursor: () => (async function* rows() { if (filter.host === host._id) yield* families; }()) }) }) });

const excel = require('../controllers/excelController');
const dashboard = require('../controllers/dashboardController');

const app = express();
const asHost = (req, res, next) => { req.user = { id: host._id }; next(); }; // stands in for the login check
app.get('/api/host/excel/guest-list.csv', excel.authorizeFeed, dashboard.exportCsv);
app.get('/api/host/export.csv', asHost, dashboard.exportCsv);
app.post('/api/host/excel', asHost, excel.connect);
app.get('/api/host/excel', asHost, excel.status);
app.delete('/api/host/excel', asHost, excel.disconnect);

let server; let base;
test.before(async () => { server = http.createServer(app); await new Promise((resolve) => server.listen(0, resolve)); base = `http://127.0.0.1:${server.address().port}/api/host`; });
test.after(() => server.close());

const basic = (password) => ({ Authorization: `Basic ${Buffer.from(`rsvp:${password}`).toString('base64')}` });
function parseCsv(text) {
  const rows = [];
  let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows;
}

test('family download groups responses and separates invited names from confirmed guests', async () => {
  const response = await fetch(`${base}/export.csv?layout=families`);
  const rows = parseCsv(await response.text());
  assert.deepEqual(rows.slice(0, 7), [
    ['Family', 'Mr King', 'Barat'], ['RSVP', 'Confirmed', ''],
    ['Invited guests', '3', ''], ['Confirmed guests', '3', ''],
    ['Name', 'Relation', 'Kids'], ['Mr King', 'Head', '–'], ['Sara', 'Daughter', '1'],
  ]);
  assert.equal(rows.filter(([key]) => key === 'Family link').length, families.length);
  assert.deepEqual(rows[8], ['', '', '']);
  assert.ok(rows.some(([key, , n]) => key === 'Quick count' && n === '4'));
  assert.ok(rows.some(([key]) => key === 'No response yet'));
  assert.ok(rows.some(([key]) => key === 'Will not attend'));
  assert.ok(rows.some(([name]) => name === "'+cmd|calc"));
  assert.ok(rows.every((row) => row.length === 3));
});

test('the connection flow gives Excel a password that loads the family data', async () => {
  assert.deepEqual(await (await fetch(`${base}/excel`)).json(), { connected: false });
  const feed = await fetch(`${base}/excel/guest-list.csv`);
  assert.equal(feed.status, 401);
  assert.match(feed.headers.get('www-authenticate'), /^Basic realm=/);

  const credentials = await (await fetch(`${base}/excel`, { method: 'POST' })).json();
  assert.equal(credentials.username, 'rsvp');
  assert.deepEqual(await (await fetch(`${base}/excel`)).json(), { connected: true });
  assert.equal((await fetch(`${base}/excel/guest-list.csv`, { headers: basic('0'.repeat(64)) })).status, 401);

  const response = await fetch(`${base}/excel/guest-list.csv`, { headers: basic(credentials.password) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF], 'a byte order mark so Excel reads Urdu and accented names');
  const text = bytes.toString('utf8');
  const rows = parseCsv(text.slice(1));

  assert.deepEqual(rows[0], ['Family Head', 'Event', 'RSVP Status', 'Row Type', 'Name', 'Relation', 'Kids Count', 'Family Total Guests', 'Invite Link', 'Invited Guests']);
  const link = (token) => `https://invite.example.test/invite/${token}`;
  assert.deepEqual(rows[1], ['Mr King', 'Barat', 'confirmed', 'Head', 'Mr King', 'head', '', '3', link('Mr_King_a7f29c8e41b05d93'), '3']);
  assert.deepEqual(rows[2], ['Mr King', 'Barat', 'confirmed', 'Member', 'Sara', 'daughter', '1', '', '', '']);
  assert.deepEqual(rows[3], ['Mrs Khan, "Aunty" & Family', 'Barat', 'confirmed', 'Quick count', '', '', '', '4', link('Mrs_Khan_0123456789abcdef'), '6']);
  assert.deepEqual(rows[4], ['Mr Sheru', 'Barat', 'pending', 'Head', 'Mr Sheru', 'head', '', '0', link('Mr_Sheru-3fa91c2d7b40'), ''], 'an older invitation has no invited count');
  assert.equal(rows[5][0], "'=HYPERLINK(\"http://evil\",\"x\")", 'formulas are neutralised');
  assert.equal(rows[5][1], '', 'a missing template leaves the event blank instead of failing');
  assert.deepEqual(rows[5].slice(2, 4), ['pending', 'Head']);
  assert.deepEqual(rows[6].slice(3, 6), ['Invited member', "'+cmd|calc", 'other'], 'pending families list who was invited');
  assert.deepEqual(rows[7].slice(2, 10), ['declined', 'Head', 'Mr Ali', 'head', '', '0', link('Mr_Ali_1111111111111111'), '2']);
  assert.equal(rows.length, 8);

  const again = Buffer.from(await (await fetch(`${base}/excel/guest-list.csv`, { headers: basic(credentials.password) })).arrayBuffer()).toString('utf8');
  assert.equal(again, text, 'refreshing the connection repeats the same rows (read-only, no duplicates)');
});

test('a replacement password disconnects the old one, and disconnecting stops the feed', async () => {
  const first = await (await fetch(`${base}/excel`, { method: 'POST' })).json();
  const second = await (await fetch(`${base}/excel`, { method: 'POST' })).json();
  assert.equal((await fetch(`${base}/excel/guest-list.csv`, { headers: basic(first.password) })).status, 401);
  assert.equal((await fetch(`${base}/excel/guest-list.csv`, { headers: basic(second.password) })).status, 200);
  await fetch(`${base}/excel`, { method: 'DELETE' });
  assert.equal((await fetch(`${base}/excel/guest-list.csv`, { headers: basic(second.password) })).status, 401);
});

test('a blocked host can no longer read the feed', async () => {
  const { password } = await (await fetch(`${base}/excel`, { method: 'POST' })).json();
  host.status = 'blocked';
  assert.equal((await fetch(`${base}/excel/guest-list.csv`, { headers: basic(password) })).status, 401);
  host.status = 'approved';
});
