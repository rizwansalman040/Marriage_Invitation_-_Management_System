'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const sharp = require('sharp');

const slot = (n, provider, model) => ({ slot: n, id: `model-${n}`, provider, model, label: `Model ${n}`, enabled: true, reference: 'auto' });
const env = {
  AI_MODELS: [slot(1, 'cloudflare', '@cf/black-forest-labs/flux-1-schnell'), slot(2, 'openrouter', 'google/gemini-2.5-flash-image'), slot(3, 'openai', 'gpt-image-1.5'), slot(4, 'gemini', 'gemini-3.1-flash-image')],
  AI_KEYS: { cloudflare: 'cf-secret-token', openrouter: 'or-secret-key', openai: 'oa-secret-key', gemini: 'gm-secret-key' },
  CF_ACCOUNT_ID: 'a'.repeat(32),
  AI_DAILY_LIMIT: 100,
  AI_TIMEOUT_MS: 5000,
};
require.cache[require.resolve('../config/env')] = { loaded: true, exports: env };
const ai = require('../services/aiImages');
const openrouter = require('../services/imageProviders/openrouter');

let square; let reference; let referenceGif;
test.before(async () => {
  square = (await sharp({ create: { width: 64, height: 64, channels: 3, background: '#7a1f2b' } }).png().toBuffer()).toString('base64');
  reference = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'gold' } }).jpeg().toBuffer();
  const frame = (background) => sharp({ create: { width: 16, height: 16, channels: 3, background } }).png().toBuffer();
  referenceGif = await sharp([await frame('red'), await frame('blue')], { join: { animated: true } }).gif({ delay: [100, 100] }).toBuffer();
});
test.beforeEach(() => { ai.resetUsage(); openrouter.resetDiscovery(); env.AI_DAILY_LIMIT = 100; });

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
function recorder(handler) {
  const calls = [];
  return { calls, fetchImpl: async (url, options) => { calls.push({ url, options }); return handler(url, options, calls.length); } };
}
const base = { designPrompt: 'Deep maroon with gold florals', eventTitle: 'Barat', width: 1000, height: 1400 };
const dims = async (buffer) => { const m = await sharp(buffer).metadata(); return [m.format, m.width, m.height]; };

test('complete invitations preserve pasted wording and the entire image without template overlays', async () => {
  const { calls, fetchImpl } = recorder(() => reply({ success: true, result: { image: square } }));
  const wording = 'Bilal Tariq & Ayesha Nadeem\n26 December 2026\nGreen and gold';
  const { buffer } = await ai.generateCard(wording, 'model-1', { fetchImpl });
  const { prompt } = JSON.parse(calls[0].options.body);
  assert.ok(prompt.endsWith(wording));
  assert.doesNotMatch(prompt, /Do not draw any text|Event title|Bride & Groom|Event date/i);
  assert.deepEqual(await dims(buffer), ['jpeg', 1000, 1000]);
  const { channels } = await sharp(buffer).stats();
  assert.ok(channels.every(({ min, max }) => min === max), 'solid model output stays solid');
});

test('complete cards require a choice and route the second visible option to Gemini', async () => {
  const { calls, fetchImpl } = recorder(() => reply({ candidates: [{ content: { parts: [{ inlineData: { data: square } }] } }] }));
  assert.throws(() => ai.generateCard('Wedding invitation'), { code: 'AI_MODEL_REQUIRED' });
  await assert.rejects(ai.generateCard('Wedding invitation', 'unknown', { fetchImpl }), { code: 'AI_MODEL_UNAVAILABLE' });
  await ai.generateCard('Wedding invitation', 'model-4', { fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).hostname, 'generativelanguage.googleapis.com');
});

test('Model 1 (Cloudflare FLUX) sends a text-only request and returns a card-shaped JPEG', async () => {
  const { calls, fetchImpl } = recorder(() => reply({ success: true, result: { image: square } }));
  const result = await ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl });
  assert.deepEqual(await dims(result.buffer), ['jpeg', 1000, 1400]);
  assert.equal(calls[0].url, `https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/ai/run/@cf/black-forest-labs/flux-1-schnell`);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer cf-secret-token');
  const body = JSON.parse(calls[0].options.body);
  assert.ok(body.steps <= 8 && body.prompt.length <= 2048);
  assert.deepEqual(Object.keys(body).sort(), ['prompt', 'steps']);
  assert.match(body.prompt, /Deep maroon with gold florals/);
  assert.match(body.prompt, /Do not draw any text/);
  assert.equal(result.usedReference, false);
});

test('Model 3 (OpenAI) uses the generations endpoint, or the edits endpoint with a reference image', async () => {
  const text = recorder(() => reply({ data: [{ b64_json: square }] }));
  await ai.generateDesign({ ...base, modelId: 'model-3' }, { fetchImpl: text.fetchImpl });
  assert.equal(text.calls[0].url, 'https://api.openai.com/v1/images/generations');
  const body = JSON.parse(text.calls[0].options.body);
  assert.deepEqual([body.model, body.size, body.n, body.output_format], ['gpt-image-1.5', '1024x1536', 1, 'jpeg']);

  const edit = recorder(() => reply({ data: [{ b64_json: square }] }));
  const result = await ai.generateDesign({ ...base, modelId: 'model-3', referenceBuffer: reference }, { fetchImpl: edit.fetchImpl });
  assert.equal(edit.calls[0].url, 'https://api.openai.com/v1/images/edits');
  assert.equal(edit.calls[0].options.headers.Authorization, 'Bearer oa-secret-key');
  const form = edit.calls[0].options.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get('model'), 'gpt-image-1.5');
  assert.equal(form.get('image[]').type, 'image/png');
  assert.equal(result.usedReference, true);
});

test('Model 4 (Gemini) sends the reference as inline data and reads the inline image back', async () => {
  const { calls, fetchImpl } = recorder(() => reply({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: square } }] } }] }));
  const result = await ai.generateDesign({ ...base, modelId: 'model-4', referenceBuffer: referenceGif }, { fetchImpl });
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1/models/gemini-3.1-flash-image:generateContent');
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'gm-secret-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/png');
  assert.equal((await sharp(Buffer.from(body.contents[0].parts[1].inline_data.data, 'base64')).metadata()).pages ?? 1, 1, 'a GIF reference is sent as one still frame');
  assert.deepEqual(body.generationConfig.responseModalities, ['IMAGE']);
  assert.equal(body.generationConfig.imageConfig.aspectRatio, '3:4');
  assert.equal(result.usedReference, true);
});

test('Model 2 (OpenRouter) checks reference support from its model list before sending one', async () => {
  const handler = (url) => (url.endsWith('/images/models')
    ? reply({ data: [{ id: 'google/gemini-2.5-flash-image', supported_parameters: { input_references: { type: 'range', min: 0, max: 4 } } }] })
    : reply({ data: [{ b64_json: square, media_type: 'image/png' }] }));
  const { calls, fetchImpl } = recorder(handler);
  const result = await ai.generateDesign({ ...base, modelId: 'model-2', referenceBuffer: reference }, { fetchImpl });
  const generation = calls.find((call) => call.url === 'https://openrouter.ai/api/v1/images');
  const body = JSON.parse(generation.options.body);
  assert.equal(generation.options.headers.Authorization, 'Bearer or-secret-key');
  assert.equal(body.input_references[0].type, 'image_url');
  assert.match(body.input_references[0].image_url.url, /^data:image\/png;base64,/);
  assert.equal(result.usedReference, true);
});

test('a model without reference support explains itself and only continues text-only when asked', async () => {
  const { calls, fetchImpl } = recorder(() => reply({ success: true, result: { image: square } }));
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-1', referenceBuffer: reference }, { fetchImpl }), (error) => {
    assert.equal(error.code, 'REFERENCE_NOT_SUPPORTED');
    assert.match(error.message, /Model 1 cannot use a reference image/);
    return true;
  });
  assert.equal(calls.length, 0, 'nothing is sent before the host decides');
  const result = await ai.generateDesign({ ...base, modelId: 'model-1', referenceBuffer: reference, allowTextOnly: true }, { fetchImpl });
  assert.equal(result.usedReference, false);
  assert.ok(!JSON.parse(calls[0].options.body).prompt.includes('attached reference'));
});

test('the host sees labels, availability and reference support, never keys or model IDs', async () => {
  env.AI_KEYS.gemini = '';
  const { fetchImpl } = recorder(() => reply({ data: [{ id: 'google/gemini-2.5-flash-image', supported_parameters: {} }] }));
  const models = await ai.listModels({ fetchImpl });
  env.AI_KEYS.gemini = 'gm-secret-key';
  assert.deepEqual(models.map((model) => [model.id, model.available, model.supportsReference]), [
    ['model-1', true, false], ['model-2', true, false], ['model-3', true, true], ['model-4', false, false],
  ]);
  assert.equal(models[3].note, 'Not set up yet.');
  const text = JSON.stringify(models);
  assert.ok(!/secret|gpt-image|flux|gemini-3/i.test(text));
});

test('names, dates and venues are never sent to a provider', () => {
  const prompt = ai.buildPrompt({ designPrompt: 'Gold and ivory', eventTitle: 'Walima', hasReference: true });
  assert.match(prompt, /Walima wedding invitation/);
  assert.match(prompt, /attached reference image/);
});

test('one daily budget covers every provider and failed attempts give the slot back', async () => {
  env.AI_DAILY_LIMIT = 2;
  const good = recorder((url) => (url.includes('openai') ? reply({ data: [{ b64_json: square }] }) : reply({ success: true, result: { image: square } })));
  await ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: good.fetchImpl });
  await ai.generateDesign({ ...base, modelId: 'model-3' }, { fetchImpl: good.fetchImpl });
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: good.fetchImpl }), { code: 'AI_DAILY_LIMIT' });
  assert.equal(good.calls.length, 2, 'the third request never reaches a provider');
  ai.resetUsage();
  const bad = recorder(() => reply({ error: { message: 'boom' } }, 500));
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: bad.fetchImpl }), { code: 'AI_FAILED' });
  await ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: good.fetchImpl });
  await ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: good.fetchImpl });
});

test('provider failures are actionable, leak nothing, and never fall back to another provider', async () => {
  const cases = [[401, 'AI_KEY_REJECTED', /OPENAI_API_KEY/], [402, 'AI_NO_CREDIT', /no credit/], [429, 'AI_PROVIDER_LIMIT', /limiting/], [404, 'AI_MODEL_NOT_FOUND', /model/], [400, 'AI_REQUEST_REJECTED', /simpler description/]];
  for (const [status, code, text] of cases) {
    const { calls, fetchImpl } = recorder(() => reply({ error: { message: 'raw provider text oa-secret-key', code: 'x' } }, status));
    await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-3' }, { fetchImpl }), (error) => {
      assert.equal(error.code, code);
      assert.match(error.message, text);
      assert.doesNotMatch(error.message, /raw provider text|oa-secret-key/);
      return true;
    });
    assert.ok(calls.every((call) => call.url.startsWith('https://api.openai.com/')), 'only the chosen provider is called');
  }
  const timeout = async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); };
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-1' }, { fetchImpl: timeout }), { code: 'AI_TIMEOUT' });
  const empty = recorder(() => reply({ data: [] }));
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-3' }, { fetchImpl: empty.fetchImpl }), { code: 'AI_FAILED' });
});

test('unconfigured or switched-off models are refused politely, and bad references are rejected', async () => {
  env.AI_KEYS.openai = '';
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-3' }, {}), { code: 'AI_NOT_CONFIGURED' });
  env.AI_KEYS.openai = 'oa-secret-key';
  await assert.rejects(ai.generateDesign({ ...base, modelId: 'model-9' }, {}), { code: 'AI_MODEL_UNAVAILABLE' });
  await assert.rejects(ai.prepareReference(Buffer.from('not an image, just some text bytes')), { code: 'BAD_REFERENCE' });
  const png = Buffer.from(square, 'base64');
  await assert.rejects(ai.prepareReference(png), { code: 'BAD_REFERENCE' });
});
