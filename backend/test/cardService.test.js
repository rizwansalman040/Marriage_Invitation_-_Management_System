'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const cloudinaryModule = require.resolve('../config/cloudinary');
const serializersModule = require.resolve('../utils/serializers');
const uploads = [];
require.cache[cloudinaryModule] = {
  exports: {
    uploader: {
      async upload(source, options) {
        uploads.push({ source, options });
        return {
          secure_url: `https://res.cloudinary.com/demo/image/upload/${options.public_id}.gif`,
          public_id: options.public_id,
        };
      },
    },
  },
};
require.cache[serializersModule] = {
  exports: { buildInviteLink: (token) => `https://weddings.example/invite/${token}` },
};

const { ensureCard } = require('../services/cardService');
const Template = require('../models/Template');
const template = {
  _id: 'template',
  baseAssetUrl: 'https://res.cloudinary.com/demo/image/upload/v1/background.gif',
  brideName: 'Elsie',
  groomName: 'Robin',
  eventTitle: 'Wedding reception',
};

test('stores a personalized GIF with the family link and reuses an unchanged stored card', async () => {
  const token = 'a'.repeat(48);
  const invite = { _id: 'card', host: 'host', familyHeadName: 'Alex & family', inviteToken: token };

  assert.equal(await ensureCard(invite, template), true);
  assert.equal(uploads[0].options.format, 'gif');
  assert.match(uploads[0].source, /Alex%20%26%20family/);
  assert.match(uploads[0].source, new RegExp(`weddings\\.example%252Finvite%252F${token}`));
  assert.ok(invite.gifUrl.endsWith('.gif'));
  assert.ok(invite.cardPublicId);
  assert.equal(await ensureCard(invite, template), false);
  assert.equal(uploads.length, 1);
  assert.equal(await ensureCard(invite, template, { force: true }), true);
  assert.notEqual(uploads[0].options.public_id, uploads[1].options.public_id);
});

test('fails before upload when the template has no usable Cloudinary background', async () => {
  const invite = { _id: 'card', host: 'host', familyHeadName: 'Alex', inviteToken: 'b'.repeat(48) };
  await assert.rejects(
    ensureCard(invite, { ...template, baseAssetUrl: 'https://example.com/background.gif' }),
    { code: 'CARD_BACKGROUND_REQUIRED' }
  );
  assert.equal(invite.gifUrl, undefined);
});

test('allows an RSVP deadline on the event day and rejects later dates', async () => {
  const document = new Template({
    host: '507f1f77bcf86cd799439011',
    baseAssetUrl: template.baseAssetUrl,
    brideName: template.brideName,
    groomName: template.groomName,
    eventTitle: template.eventTitle,
    eventDate: '2027-01-15',
    rsvpDeadline: '2027-01-15',
    venue: 'Town hall',
  });
  await document.validate();
  assert.equal(Template.isPastDeadline(document, new Date('2027-01-15T12:00:00Z')), false);
  document.rsvpDeadline = '2027-01-16';
  await assert.rejects(document.validate(), /RSVP deadline must be on or before the event date/);
});
