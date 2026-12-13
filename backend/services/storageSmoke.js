'use strict';

/**
 * Live storage check using a temporary object: upload a small image, read it back through the same
 * S3 path the renderer uses, fetch it from the public URL guests use, verify bytes and content type,
 * then delete it. Used by `npm run storage:smoke` and unit-tested with a fake storage.
 */

const { randomUUID } = require('node:crypto');

async function tinyPng() {
  const sharp = require('sharp');
  return sharp({ create: { width: 8, height: 8, channels: 3, background: '#7a1f2b' } }).png().toBuffer();
}

/**
 * @param {{storage: object, fetchImpl?: Function, makeImage?: Function}} deps
 * @returns {Promise<{ok: boolean, steps: Array<{name: string, ok: boolean, detail: string}>}>}
 */
async function runStorageSmokeTest({ storage, fetchImpl = fetch, makeImage = tinyPng }) {
  const steps = [];
  const record = (name, ok, detail) => { steps.push({ name, ok, detail }); return ok; };
  const key = `r2/wedding-invitations/smoke-test/${randomUUID()}.png`;
  const png = await makeImage();
  let uploaded = false;
  try {
    const problems = storage.configProblems();
    if (!record('Settings', problems.length === 0, problems.join(' ') || 'All R2 settings look valid.')) return { ok: false, steps };

    const put = await storage.put(key, png, 'image/png').then((value) => ({ value }), (error) => ({ error }));
    if (!record('Upload', !put.error, put.error ? put.error.message : 'Temporary image stored.')) return { ok: false, steps };
    uploaded = true;

    const stored = await storage.read(key).then((value) => ({ value }), (error) => ({ error }));
    const sameBytes = !stored.error && Buffer.compare(stored.value.body, png) === 0;
    const storedType = stored.value?.contentType;
    record('Read back (S3 API)', sameBytes && storedType === 'image/png',
      stored.error ? stored.error.message : sameBytes ? `Bytes match, content type ${storedType}.` : 'The stored bytes differ from the upload.');

    const response = await fetchImpl(put.value.url, { signal: AbortSignal.timeout(20_000), redirect: 'follow' }).catch((error) => ({ failure: error }));
    if (response.failure) {
      record('Public URL', false, 'The public address could not be reached. Check R2_PUBLIC_URL.');
    } else {
      const bytes = response.ok ? Buffer.from(await response.arrayBuffer()) : Buffer.alloc(0);
      const type = response.headers.get('content-type') || '';
      const detail = !response.ok
        ? `Guests would get HTTP ${response.status}. Turn on public access for the bucket (R2 > bucket > Settings > Public access) or attach a custom domain, then update R2_PUBLIC_URL.`
        : `HTTP ${response.status}, content type ${type}, ${bytes.length} bytes.`;
      record('Public URL (what guests load)', response.ok && type.startsWith('image/png') && Buffer.compare(bytes, png) === 0, detail);
    }
  } finally {
    if (uploaded) {
      const removed = await storage.remove(key).then(() => true, () => false);
      record('Cleanup', removed, removed ? 'Temporary image deleted.' : `Delete failed. Remove ${key} from the bucket manually.`);
    }
  }
  return { ok: steps.every((step) => step.ok), steps };
}

module.exports = { runStorageSmokeTest };
