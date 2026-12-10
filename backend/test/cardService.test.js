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

const { ensureCard, buildCardUrl, computeFingerprint } = require('../services/cardService');
const { parseLayout } = require('../utils/cardLayout');
const Template = require('../models/Template');
const template = {
  _id: 'template',
  baseAssetUrl: 'https://res.cloudinary.com/demo/image/upload/v1/background.gif',
  brideName: 'Elsie',
  groomName: 'Robin',
  eventTitle: 'Wedding reception',
};

test('saved layers render in order with responsive coordinates and personalized text', () => {
  const owner = '507f1f77bcf86cd799439011';
  const mediaPath = `wedding-invitations/layer-media/${owner}/flowers`;
  const media = { id: 'flowers', kind: 'gif', x: 25, y: 75, width: 20, height: 10, rotation: 15,
    url: `https://res.cloudinary.com/demo/image/upload/v1/${mediaPath}.gif` };
  const name = { id: 'name', kind: 'text', field: 'guest', x: 50, y: 40, width: 80, height: 10, rotation: 0,
    text: '', font: 'Arial', size: 5, color: '#ffeebb', italic: false, bold: true };
  const layers = parseLayout(JSON.stringify([media, name]), owner, 'demo');
  const custom = { ...template, layers, cardWidth: 1000, cardHeight: 1400 };
  const url = buildCardUrl(custom, 'Alex & family');
  assert.ok(url.includes(`l_${mediaPath.replaceAll('/', ':')},c_fit,w_200,h_140/a_15/fl_layer_apply,g_center,x_-250,y_350`));
  assert.ok(url.includes('l_text:Arial_50_bold_center:Alex%20%26%20family'));
  assert.ok(url.indexOf('l_wedding-') < url.indexOf('l_text:'));
  assert.notEqual(computeFingerprint(custom, 'Alex'), computeFingerprint({ ...custom, layers: [...layers].reverse() }, 'Alex'));
  assert.throws(() => parseLayout(JSON.stringify([media]), '507f1f77bcf86cd799439012', 'demo'), /own account/);
  const shared = new Map([[media.url, { url: media.url, publicId: mediaPath, format: 'gif' }]]);
  assert.equal(parseLayout(JSON.stringify([media]), 'new-user', 'demo', shared)[0].publicId, mediaPath);
  assert.throws(() => parseLayout(JSON.stringify([media]), owner, 'demo', new Map()), /shared library/);
});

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
