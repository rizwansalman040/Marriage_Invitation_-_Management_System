'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { runStorageSmokeTest } = require('../services/storageSmoke');

const image = Buffer.from('pretend-png-bytes');
function fakeStorage({ problems = [], failPut = false, readBack = image } = {}) {
  const objects = new Map();
  return {
    objects,
    configProblems: () => problems,
    put: async (key, body) => { if (failPut) throw new Error('R2 rejected the signature.'); objects.set(key, body); return { url: `https://cdn.test/${key}`, publicId: key }; },
    read: async (key) => ({ body: objects.has(key) ? readBack : Buffer.alloc(0), contentType: 'image/png' }),
    remove: async (key) => { objects.delete(key); },
  };
}
const response = (status, body = image, type = 'image/png') => ({ ok: status < 400, status, headers: { get: () => type }, arrayBuffer: async () => body });

test('passes when upload, S3 read and public delivery all match, then cleans up', async () => {
  const storage = fakeStorage();
  const result = await runStorageSmokeTest({ storage, makeImage: async () => image, fetchImpl: async () => response(200) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.steps.map((step) => step.name), ['Settings', 'Upload', 'Read back (S3 API)', 'Public URL (what guests load)', 'Cleanup']);
  assert.equal(storage.objects.size, 0);
});

test('a private bucket is reported as a guest-delivery failure with the fix', async () => {
  const storage = fakeStorage();
  const result = await runStorageSmokeTest({ storage, makeImage: async () => image, fetchImpl: async () => response(403, Buffer.alloc(0)) });
  assert.equal(result.ok, false);
  assert.match(result.steps.find((step) => step.name.startsWith('Public URL')).detail, /HTTP 403.*public access/);
  assert.equal(storage.objects.size, 0);
});

test('bad settings and failed uploads stop early with the reason', async () => {
  const noSettings = await runStorageSmokeTest({ storage: fakeStorage({ problems: ['R2_BUCKET is missing.'] }), makeImage: async () => image });
  assert.deepEqual([noSettings.ok, noSettings.steps.length], [false, 1]);
  const noUpload = await runStorageSmokeTest({ storage: fakeStorage({ failPut: true }), makeImage: async () => image });
  assert.equal(noUpload.ok, false);
  assert.match(noUpload.steps[1].detail, /signature/);
  assert.ok(!noUpload.steps.some((step) => step.name === 'Cleanup'));
});

test('different bytes coming back are detected', async () => {
  const result = await runStorageSmokeTest({ storage: fakeStorage({ readBack: Buffer.from('other') }), makeImage: async () => image, fetchImpl: async () => response(200) });
  assert.equal(result.ok, false);
  assert.match(result.steps.find((step) => step.name.startsWith('Read back')).detail, /differ/);
});
