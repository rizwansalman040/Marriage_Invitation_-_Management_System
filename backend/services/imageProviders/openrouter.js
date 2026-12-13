'use strict';

// OpenRouter Image API. POST /api/v1/images { model, prompt, aspect_ratio, input_references? } -> data[].b64_json.
// Reference images are passed as input_references data URLs. Whether a model accepts them is listed by
// GET /api/v1/images/models (supported_parameters.input_references), which is how support is detected.
const { send, noImage, closestRatio } = require('./common');

const DISCOVERY_TTL_MS = 15 * 60 * 1000;
let discovered = { at: 0, models: null };

/** @returns {Promise<boolean|null>} true/false from OpenRouter's model list, null when it cannot be checked. */
async function referenceSupport(model, { fetchImpl = fetch, timeoutMs = 8000, now = Date.now() } = {}) {
  if (!discovered.models || now - discovered.at > DISCOVERY_TTL_MS) {
    try {
      const response = await fetchImpl('https://openrouter.ai/api/v1/images/models', { signal: AbortSignal.timeout(timeoutMs) });
      const json = response.ok ? await response.json() : null;
      if (!Array.isArray(json?.data)) return null;
      discovered = { at: now, models: new Map(json.data.map((item) => [item.id, Boolean(item.supported_parameters?.input_references)])) };
    } catch {
      return null;
    }
  }
  return discovered.models.has(model) ? discovered.models.get(model) : null;
}

module.exports = {
  id: 'openrouter',
  referenceByDefault: null, // decided by referenceSupport()
  referenceSupport,
  resetDiscovery: () => { discovered = { at: 0, models: null }; },
  async generate({ model, prompt, reference, width, height, key, timeoutMs, fetchImpl }) {
    const body = { model, prompt, n: 1, aspect_ratio: closestRatio(width, height) };
    if (reference) {
      body.input_references = [{ type: 'image_url', image_url: { url: `data:${reference.mime};base64,${reference.buffer.toString('base64')}` } }];
    }
    const json = await send('openrouter', 'https://openrouter.ai/api/v1/images', {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), timeoutMs, fetchImpl,
    });
    const encoded = json?.data?.[0]?.b64_json;
    if (!encoded) throw noImage('openrouter');
    return Buffer.from(encoded, 'base64');
  },
};
