'use strict';

// Cloudflare Workers AI, FLUX.1 schnell: text to image only (no reference image input).
// POST /accounts/{id}/ai/run/{model}  { prompt (max 2048), steps (max 8), seed }  ->  { result: { image: base64 JPEG } }
const { send, noImage } = require('./common');

module.exports = {
  id: 'cloudflare',
  referenceByDefault: false,
  async generate({ model, prompt, key, accountId, timeoutMs, fetchImpl }) {
    const json = await send('cloudflare', `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 6, seed: Math.floor(Math.random() * 1e9) }),
      timeoutMs, fetchImpl,
    });
    const encoded = json?.result?.image || json?.image;
    if (!encoded) throw noImage('cloudflare');
    return Buffer.from(encoded, 'base64');
  },
};
