'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const sharp = require('sharp');

const env = { FRONTEND_PUBLIC_URL: 'https://invite.example.test', R2_PUBLIC_URL: 'https://art.example.test', R2_PUBLIC_URL_ALIASES: [] };
require.cache[require.resolve('../config/env')] = { loaded: true, exports: env };

const stored = new Map();
const puts = [];
const removed = [];
const isR2Key = (key) => /^r2\/wedding-invitations\/[a-z\d/_.-]+$/i.test(String(key));
require.cache[require.resolve('../services/r2Storage')] = { loaded: true, exports: {
  isR2Key,
  owns: (key, url) => isR2Key(key) && url === `${env.R2_PUBLIC_URL}/${key}`,
  put: async (key, body, contentType, options = {}) => { puts.push({ key, body, contentType, options }); stored.set(key, body); return { url: `${env.R2_PUBLIC_URL}/${key}`, publicId: key }; },
  read: async (key) => ({ body: stored.get(key) }),
  remove: async (key) => { removed.push(key); },
} };

const { ensureCard, ensureTemplateExport, computeFingerprint, buildLayers, attachAiCard } = require('../services/cardService');
const Template = require('../models/Template');
const { parseLayout } = require('../utils/cardLayout');

const backgroundKey = 'r2/wedding-invitations/templates/host/background.jpg';
const template = {
  _id: 'template-1',
  host: 'host-1',
  baseAssetUrl: `${env.R2_PUBLIC_URL}/${backgroundKey}`,
  basePublicId: backgroundKey,
  brideName: 'Ayesha',
  groomName: 'Ali',
  eventTitle: 'Barat',
  eventDate: '2027-01-15',
  venue: 'Town hall',
  message: 'Dinner and dancing to follow',
  cardWidth: 600,
  cardHeight: 840,
};
const info = (buffer) => sharp(buffer, { pages: -1 }).metadata();

test('private wedding cards include the selected guest without changing the template', () => {
  const guest = 'Mr Sheru and family';
  const text = buildLayers(template, guest, '', { dedication: true }).layers.map((layer) => layer.text);
  for (const line of ['Ayesha & Ali', 'A special invitation for', guest, template.venue]) assert.ok(text.includes(line));
  const shared = buildLayers(template, '', '').layers.map((layer) => layer.text);
  assert.ok(!shared.includes(guest) && !shared.includes('A special invitation for'));
});

test('custom text positions survive layout validation and template storage while field text updates', () => {
  const moved = ['title', 'couple', 'message', 'date', 'venue', ''].map((field, i) => ({
    id: 'line-' + i, kind: 'text', field, text: field ? '' : 'Welcome', x: 31 + i, y: 10 + 13 * i,
    width: 60, height: 10, rotation: 12, color: '#fff8ec', size: 4, font: 'Georgia', bold: false, italic: false,
  }));
  const saved = new Template({ ...template, layers: parseLayout(JSON.stringify(moved)) }).toObject();
  const { layers } = buildLayers({ ...saved, message: 'New message' }, '', '');
  assert.deepEqual(layers.slice(0, moved.length).map(({ x, y, rotation }) => [x, y, rotation]),
    moved.map(({ x, y, rotation }) => [x, y, rotation]));
  assert.equal(layers[2].text, 'New message');
  assert.equal(layers[5].text, 'Welcome');
});

test.before(async () => {
  stored.set(backgroundKey, await sharp({ create: { width: 600, height: 840, channels: 3, background: '#7a1f2b' } }).jpeg().toBuffer());
});

test('a personalized card is a real GIF carrying the family link, and an unchanged card is reused', async () => {
  const invite = { _id: 'invite-1', host: 'host-1', familyHeadName: 'Mr King', inviteToken: 'Mr_King_a7f29c8e41b05d93' };
  assert.equal(await ensureCard(invite, template), true);
  assert.match(invite.gifUrl, /^https:\/\/art\.example\.test\/r2\/wedding-invitations\/cards\/host-1\/invite-1-[0-9a-f-]{36}\.gif$/);
  assert.equal(puts.at(-1).contentType, 'image/gif');
  assert.equal(puts.at(-1).body.toString('ascii', 0, 3), 'GIF');
  const layers = buildLayers(template, 'Mr King', `${env.FRONTEND_PUBLIC_URL}/invite/${invite.inviteToken}`).layers;
  assert.ok(layers.some((layer) => layer.text === `${env.FRONTEND_PUBLIC_URL}/invite/${invite.inviteToken}`));
  assert.ok(layers.some((layer) => layer.text === 'Dinner and dancing to follow'));
  const count = puts.length;
  assert.equal(await ensureCard(invite, template), false);
  assert.equal(puts.length, count);
  assert.equal(await ensureCard({ ...invite, familyHeadName: 'Mr Khan' }, template), true);
});

test('a card with sparkle motion is an animated GIF, a JPEG export is a still JPEG', async () => {
  const sparkle = { ...template, animation: 'sparkle' };
  const gifDoc = { ...sparkle };
  assert.equal(await ensureTemplateExport(gifDoc, 'gif'), true);
  const gif = await info(puts.at(-1).body);
  assert.equal(gif.format, 'gif');
  assert.ok(gif.pages > 1, 'the GIF should have several frames');
  assert.match(puts.at(-1).options.contentDisposition, /attachment; filename="invitation-template\.gif"/);

  const jpegDoc = { ...sparkle };
  assert.equal(await ensureTemplateExport(jpegDoc, 'jpeg'), true);
  assert.equal(puts.at(-1).contentType, 'image/jpeg');
  assert.equal((await info(puts.at(-1).body)).format, 'jpeg');
  assert.match(jpegDoc.exportJpegUrl, /\.jpg$/);
  assert.equal(await ensureTemplateExport(jpegDoc, 'jpeg'), false);
});

test('a still template exports a single-frame GIF and replacing an export removes the old file', async () => {
  const doc = { ...template, animation: 'none' };
  await ensureTemplateExport(doc, 'gif');
  assert.equal((await info(puts.at(-1).body)).pages ?? 1, 1);
  const first = doc.exportGifPublicId;
  doc.venue = 'Another hall';
  await ensureTemplateExport(doc, 'gif');
  assert.notEqual(doc.exportGifPublicId, first);
  assert.ok(removed.includes(first));
});

test('every look setting changes the fingerprint, so cards rebuild when they should', () => {
  const base = computeFingerprint(template, 'Mr King');
  for (const change of [{ message: 'x' }, { animation: 'petals' }, { venue: 'y' }, { cardWidth: 700 }]) {
    assert.notEqual(computeFingerprint({ ...template, ...change }, 'Mr King'), base);
  }
  assert.notEqual(computeFingerprint(template, 'Mr King', 'jpeg'), base);
  assert.equal(computeFingerprint(template, ' Mr   King '), base);
});

test('a template that still points at the earlier image service renders from its public address', async () => {
  const { renderCard } = require('../services/r2CardRenderer');
  const legacy = { ...template, basePublicId: 'wedding-invitations/templates/old', baseAssetUrl: 'https://res.cloudinary.com/demo/image/upload/v1/bg.jpg' };
  const calls = [];
  const rendered = await renderCard(legacy, [], { load: async (key, url) => { calls.push(url); return stored.get(backgroundKey); } });
  assert.equal(rendered.contentType, 'image/gif');
  assert.deepEqual(calls, [legacy.baseAssetUrl]);
  await assert.rejects(renderCard({ ...legacy, baseAssetUrl: 'https://evil.example/x.jpg' }, []), { code: 'CARD_BACKGROUND_REQUIRED' });
});

test('GIF sticker animates on the invitation and stays on frame one for JPG and PDF', async () => {
  const { renderCard } = require('../services/r2CardRenderer');
  const key = 'r2/wedding-invitations/layer-media/host/flowers.gif';
  const url = 'https://art.example.test/' + key;
  const frame = (background) => sharp({ create: { width: 30, height: 30, channels: 3, background } }).png().toBuffer();
  stored.set(key, await sharp([await frame('red'), await frame('blue')], { join: { animated: true } })
    .gif({ delay: [100, 100] }).toBuffer());
  const layers = parseLayout(JSON.stringify([{
    id: 'sticker', kind: 'gif', x: 25, y: 35, width: 15, height: 15, rotation: 0, url,
  }]), 'host', new Map([[url, { publicId: key, format: 'gif' }]]));
  const pixel = async (buffer, page) => sharp(buffer, { page }).extract({ left: 150, top: 294, width: 1, height: 1 }).raw().toBuffer();
  const jpg = await renderCard(template, layers, { format: 'jpeg' });
  assert.ok((await pixel(jpg.buffer, 0))[0] > 220);
  const invite = { _id: 'sticker', host: 'host', familyHeadName: 'Mr King', inviteToken: 'family' };
  await ensureCard(invite, { ...template, layers });
  const gif = stored.get(invite.cardPublicId);
  const { pages } = await info(gif);
  assert.ok(pages > 1);
  assert.ok((await pixel(gif, 0))[0] > 220);
  assert.ok((await pixel(gif, pages - 1))[2] > 220);
});

test('a shared AI invitation gets an independent copy with no extra text', async () => {
  const invite = { _id: 'ai', host: 'host' };
  await attachAiCard(invite, { publicId: backgroundKey, aiMotion: 'none' });
  assert.notEqual(invite.cardPublicId, backgroundKey);
  assert.deepEqual(stored.get(invite.cardPublicId), stored.get(backgroundKey));
});

test('allows an RSVP deadline on the event day and rejects later dates', async () => {
  const document = new Template({
    host: '507f1f77bcf86cd799439011', baseAssetUrl: template.baseAssetUrl, brideName: 'A', groomName: 'B',
    eventTitle: 'Barat', eventDate: '2027-01-15', rsvpDeadline: '2027-01-15', venue: 'Town hall',
  });
  await document.validate();
  assert.equal(Template.isPastDeadline(document, new Date('2027-01-15T12:00:00Z')), false);
  document.rsvpDeadline = '2027-01-16';
  await assert.rejects(document.validate(), /RSVP deadline must be on or before the event date/);
});
