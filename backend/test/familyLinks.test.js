'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require.cache[require.resolve('../config/env')] = { loaded: true, exports: { FRONTEND_PUBLIC_URL: 'https://invite.example.test' } };
const cards = [];
require.cache[require.resolve('../services/cardService')] = { loaded: true, exports: {
  ensureCard: async (invite) => { invite.gifUrl = `https://art.example.test/cards/${invite.inviteToken}.gif`; invite.cardPublicId = `r2/wedding-invitations/cards/${invite.inviteToken}.gif`; cards.push(invite.inviteToken); return true; },
} };
const deleted = [];
require.cache[require.resolve('../services/uploadService')] = { loaded: true, exports: { deleteAsset: async (id) => { deleted.push(id); } } };

const FamilyInvite = require('../models/FamilyInvite');
const Template = require('../models/Template');
const User = require('../models/User');
const { makeInviteToken } = require('../utils/inviteToken');
const { tokenRules, inviteCreateRules } = require('../middleware/validators');
const { toInviteDTO } = require('../utils/serializers');
const invites = require('../controllers/inviteController');
const publicInvites = require('../controllers/publicController');
const { validate } = require('../middleware/validate');

const template = { _id: '507f1f77bcf86cd799439011', host: '507f191e810c19729de860ea', eventTitle: 'Barat', brideName: 'A', groomName: 'B', eventDate: new Date('2027-01-15') };
Template.findOne = () => ({ lean: async () => template });

const run = (handler, req) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, setHeader() {}, set() { return this; }, json(body) { resolve({ statusCode: this.statusCode, body }); } };
  handler({ user: { id: template.host }, params: {}, query: {}, body: {}, ...req }, res, reject);
});
/** Runs real express-validator rules over a request and returns the validation error, if any. */
async function validateBody(rules, req) {
  const request = { body: {}, params: {}, query: {}, ...req };
  let error;
  for (const middleware of validate(rules)) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { middleware(request, {}, (err) => { if (err) error = err; resolve(); }); });
    if (error) break;
  }
  return { req: request, error };
}

test('family links look like Mr_King_ plus 16 random hex characters', () => {
  assert.match(makeInviteToken('Mr King'), /^Mr_King_[a-f0-9]{16}$/);
  assert.match(makeInviteToken('  Dr. Ahmed   Raza & Family  '), /^Dr_Ahmed_Raza_Family_[a-f0-9]{16}$/);
  assert.match(makeInviteToken('Müller / Zoë <script>'), /^Muller_Zoe_script_[a-f0-9]{16}$/);
  assert.match(makeInviteToken('محمد خان'), /^family_[a-f0-9]{16}$/);
  assert.match(makeInviteToken('A'.repeat(90)), /^A{40}_[a-f0-9]{16}$/);
  assert.equal(new Set(Array.from({ length: 2000 }, () => makeInviteToken('Mr King'))).size, 2000);
});

test('new and older link shapes open, other shapes do not', async () => {
  const opens = async (inviteToken) => !(await validateBody(tokenRules, { params: { inviteToken } })).error;
  for (const token of [makeInviteToken('Mr King'), 'Mr_Sheru-3fa91c2d7b40', 'a'.repeat(48)]) assert.equal(await opens(token), true, token);
  for (const token of ['Mr_King_a7f29c8e', 'Mr King_a7f29c8e41b05d93', '../etc/passwd', 'x'.repeat(80)]) assert.equal(await opens(token), false, token);
});

test('invited counts: head counts once, listed members add, a direct total includes the head', () => {
  assert.equal(FamilyInvite.countInvited({ invitedMode: 'members', invitedMembers: [{ name: 'Sara' }, { name: 'Omar' }] }), 3);
  assert.equal(FamilyInvite.countInvited({ invitedMode: 'members', invitedMembers: [] }), 1);
  assert.equal(FamilyInvite.countInvited({ invitedMode: 'total', invitedTotal: 1 }), 1);
  assert.equal(FamilyInvite.countInvited({ invitedMode: 'total', invitedTotal: 6 }), 6);
  assert.equal(FamilyInvite.countInvited({ rsvpStatus: 'confirmed' }), null, 'older invitations have no invited count');
  const dto = toInviteDTO({ _id: 'x', familyHeadName: 'Mr King', inviteToken: 't', invitedMode: 'total', invitedTotal: 6, rsvpStatus: 'confirmed', rsvpMode: 'quick', totalCount: 4 });
  assert.deepEqual([dto.invitedCount, dto.attendingCount], [6, 4]);
});

test('the create form accepts a member list or a direct total and rejects bad input', async () => {
  const ok = { familyHeadName: 'Mr King', templateId: template._id };
  assert.equal((await validateBody(inviteCreateRules, { body: { ...ok, invitedMode: 'members', invitedMembers: [{ name: 'Sara', relation: 'daughter' }] } })).error, undefined);
  assert.equal((await validateBody(inviteCreateRules, { body: { ...ok, invitedMode: 'total', invitedTotal: '1' } })).error, undefined);
  assert.equal((await validateBody(inviteCreateRules, { body: ok })).error, undefined, 'older clients that send neither still work');
  for (const bad of [{ invitedMode: 'total', invitedTotal: 0 }, { invitedMode: 'total' }, { invitedMode: 'total', invitedTotal: 201 },
    { invitedMode: 'members', invitedMembers: [{ name: '' }] }, { invitedMode: 'members', invitedMembers: [{ name: 'A', relation: 'cousin' }] }, { invitedMode: 'other' }]) {
    assert.ok((await validateBody(inviteCreateRules, { body: { ...ok, ...bad } })).error, JSON.stringify(bad));
  }
});

test('creating a family stores the invited guests and the link; a token collision draws a new token', async () => {
  const saved = [];
  let collisions = 1;
  FamilyInvite.prototype.save = async function save() {
    if (collisions-- > 0) throw Object.assign(new Error('E11000'), { code: 11000, keyPattern: { inviteToken: 1 } });
    saved.push(this);
    return this;
  };
  const { body } = await run(invites.createInvite, { body: { familyHeadName: 'Mr King', templateId: template._id, invitedMode: 'members', invitedMembers: [{ name: 'Sara', relation: 'daughter' }, { name: 'Omar', relation: 'son' }] } });
  assert.equal(cards.length >= 2, true, 'a new card (with the new link) is rendered after a collision');
  assert.equal(deleted.length, 1, 'the card made for the rejected token is removed');
  assert.match(body.invite.inviteLink, /^https:\/\/invite\.example\.test\/invite\/Mr_King_[a-f0-9]{16}$/);
  assert.deepEqual([body.invite.invitedMode, body.invite.invitedCount], ['members', 3]);

  const second = await run(invites.createInvite, { body: { familyHeadName: 'Mrs Khan', templateId: template._id, invitedMode: 'total', invitedTotal: 5 } });
  assert.deepEqual([second.body.invite.invitedMode, second.body.invite.invitedCount, second.body.invite.invitedMembers], ['total', 5, []]);
  assert.equal(saved.length, 2);
  const before = cards.length;
  const input = { familyHeadName: 'Link Only', invitedMode: 'total', invitedTotal: 2 };
  assert.equal((await validateBody(inviteCreateRules, { body: input })).error, undefined);
  const direct = await run(invites.createInvite, { body: input });
  assert.equal(direct.body.invite.template, null);
  assert.ok(direct.body.invite.inviteLink);
  assert.equal(cards.length, before);
});

test('editing the name or the guest count never changes the link that was already sent', async () => {
  const invite = new FamilyInvite({ host: template.host, template: template._id, familyHeadName: 'Mr King', inviteToken: 'Mr_King_a7f29c8e41b05d93', invitedMode: 'members', invitedMembers: [{ name: 'Sara' }] });
  FamilyInvite.findOne = async () => invite;
  FamilyInvite.prototype.save = async function save() { return this; };
  const before = invite.inviteToken;
  const { body } = await run(invites.updateInvite, { params: { id: 'x' }, body: { familyHeadName: 'Mr Khan', invitedMode: 'total', invitedTotal: 7 } });
  assert.equal(body.invite.inviteToken, before);
  assert.equal(body.invite.familyHeadName, 'Mr Khan');
  assert.deepEqual([body.invite.invitedMode, body.invite.invitedCount, body.invite.invitedMembers.length], ['total', 7, 0]);
});

test('the public page shows the right family and invited count, and older invitations still open', async () => {
  User.exists = async () => true;
  const row = (extra) => ({ familyHeadName: 'Mr King', gifUrl: 'g', rsvpMode: 'detailed', rsvpStatus: 'pending', totalCount: 0, members: [], isLocked: false, host: 'h', template: { brideName: 'A', groomName: 'B', eventTitle: 'Barat', eventDate: new Date('2027-01-15'), venue: 'V' }, ...extra });
  const chain = (value) => ({ select: () => ({ populate: () => ({ lean: async () => value }) }) });
  FamilyInvite.findOne = () => chain(row({ invitedMode: 'members', invitedMembers: [{ name: 'Sara', relation: 'daughter' }] }));
  let page = (await run(publicInvites.getPublicInvite, { params: { inviteToken: 'Mr_King_a7f29c8e41b05d93' } })).body;
  assert.deepEqual([page.invite.familyHeadName, page.invite.invited.count, page.invite.invited.members], ['Mr King', 2, [{ name: 'Sara', relation: 'daughter' }]]);
  FamilyInvite.findOne = () => chain(row({ invitedMode: 'total', invitedTotal: 5 }));
  page = (await run(publicInvites.getPublicInvite, { params: { inviteToken: 'x' } })).body;
  assert.deepEqual([page.invite.invited.mode, page.invite.invited.count, page.invite.invited.members], ['total', 5, []]);
  FamilyInvite.findOne = () => chain(row({}));
  page = (await run(publicInvites.getPublicInvite, { params: { inviteToken: 'Mr_Sheru-3fa91c2d7b40' } })).body;
  assert.equal(page.invite.invited, null);
  FamilyInvite.findOne = () => chain(row({ template: null, gifUrl: '' }));
  page = (await run(publicInvites.getPublicInvite, { params: { inviteToken: 'x' } })).body;
  assert.deepEqual(page.event, {});
  assert.equal(page.invite.canEdit, true);
  assert.equal(page.invite.familyHeadName, 'Mr King');
});
