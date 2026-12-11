'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const sharp = require('sharp');

const env = {
  AI_API_TOKEN: 'test-token',
  AI_DAILY_LIMIT: 2,
  CLOUDINARY_CLOUD_NAME: 'a'.repeat(32),
};
require.cache[require.resolve('../config/env')] = { loaded: true, exports: env };
const { generateBackground, buildPrompt } = require('../services/aiBackground');

async function fakeImage() {
  const jpeg = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#7a1f2b' } }).jpeg().toBuffer();
  return jpeg.toString('base64');
}
const okFetch = (calls) => async (url, options) => {
  calls.push({ url, options });
  return { ok: true, status: 200, json: async () => ({ success: true, result: { image: await fakeImage() } }) };
};

test('prompt asks for no lettering and strips control characters', () => {
  const prompt = buildPrompt({ style: 'royal', eventTitle: 'Barat\n<b>', notes: 'peacock\u0000 feathers' });
  assert.match(prompt, /no text, no letters/);
  assert.doesNotMatch(prompt, /[\u0000-\u001f<>]/);
  assert.match(prompt, /peacock feathers/);
});

test('returns a JPEG cropped to the card size and calls the Workers AI endpoint', async () => {
  const calls = [];
  const buffer = await generateBackground({ style: 'floral', width: 1000, height: 1400 }, { fetchImpl: okFetch(calls) });
  const info = await sharp(buffer).metadata();
  assert.deepEqual([info.format, info.width, info.height], ['jpeg', 1000, 1400]);
  assert.equal(calls[0].url, `https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/ai/run/@cf/black-forest-labs/flux-1-schnell`);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-token');
  assert.ok(JSON.parse(calls[0].options.body).steps <= 8);
});

test('daily limit blocks extra requests and failed calls do not use a slot', async () => {
  // One slot is already used by the previous test; one remains.
  const failing = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(generateBackground({ style: 'royal' }, { fetchImpl: failing }), { code: 'AI_FAILED' });
  await generateBackground({ style: 'royal' }, { fetchImpl: okFetch([]) });
  await assert.rejects(generateBackground({ style: 'royal' }, { fetchImpl: okFetch([]) }), { code: 'AI_DAILY_LIMIT' });
});

test('maps a rejected token to a clear error', async () => {
  env.AI_DAILY_LIMIT = 50;
  const denied = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(generateBackground({ style: 'royal' }, { fetchImpl: denied }), { code: 'AI_TOKEN_REJECTED' });
});
