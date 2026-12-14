'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const asset = { _id: 'shared', publicId: 'r2/wedding-invitations/templates/host/background.gif', state: 'active', url: 'https://art.example.test/r2/wedding-invitations/templates/host/background.gif' };
const hidden = new Map();
let inUse = false;
let destroys = 0;

function mock(path, exports) {
  require.cache[require.resolve(path)] = { loaded: true, exports };
}

function visible(filter) {
  return filter.state === asset.state
    && (!filter._id?.$nin || !filter._id.$nin.includes(asset._id))
    && (!filter._id?.$in || filter._id.$in.includes(asset._id));
}

mock('../models/MediaAsset', {
  find: (filter) => ({
    select: () => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => visible(filter) ? [asset] : [] }) }) }) }),
  }),
  countDocuments: async (filter) => Number(visible(filter)),
  exists: async () => asset.state === 'active' ? asset : null,
  findOneAndUpdate: () => ({ lean: async () => { asset.state = 'deleting'; return asset; } }),
  updateOne: async (_filter, update) => { asset.state = update.$set.state; },
});
mock('../models/HiddenMedia', {
  distinct: async (_field, { user }) => hidden.get(user) || [],
  updateOne: async ({ user, asset: id }) => { hidden.set(user, [id]); },
  deleteOne: async ({ user }) => { hidden.delete(user); },
  deleteMany: async () => { hidden.clear(); },
});
mock('../models/Template', { exists: async () => inUse, ANIMATIONS: ['none', 'sparkle', 'petals'] });
mock('../config/env', {});
mock('../services/mediaLibrary', { importExistingMedia: async () => {} });
mock('../services/r2Storage', { isR2Key: (key) => /^r2\//.test(key), remove: async () => { destroys += 1; } });
const media = require('../controllers/mediaController');

test('AI templates preserve the JPEG and motion, exclude prompts and clean up a failed upload', async (t) => {
  const storage = require('../services/r2Storage');
  const assets = require('../models/MediaAsset');
  const jpeg = await require('sharp')({ create: { width: 80, height: 100, channels: 3, background: 'gold' } }).jpeg().toBuffer();
  const objects = new Map();
  let saved;
  const original = { ...storage };
  t.after(() => {
    Object.assign(storage, original);
    delete storage.put;
    delete storage.read;
    delete assets.create;
    delete assets.findOne;
  });
  storage.put = async (publicId, body) => {
    objects.set(publicId, body);
    return { publicId, url: 'https://art.example.test/' + publicId };
  };
  storage.read = async (key) => ({ body: objects.get(key) });
  storage.remove = async (key) => objects.delete(key);
  assets.create = async (fields) => { saved = fields; return { _id: 'card' }; };
  const share = (buffer) => new Promise((resolve, reject) => {
    media.shareAiTemplate({
      user: { id: 'host' }, body: { animation: 'sparkle', designPrompt: 'private' }, file: { buffer },
    }, { status() { return this; }, json: resolve }, reject);
  });
  await assert.rejects(share(Buffer.from('invalid')), /valid invitation/);
  assert.equal(objects.size, 0);
  assert.equal((await share(jpeg)).id, 'card');
  assert.equal(saved.aiMotion, 'sparkle');
  assert.equal(saved.designPrompt, undefined);
  assets.findOne = (filter) => ({ lean: async () => {
    assert.deepEqual(filter, { _id: 'card', state: 'active', aiMotion: { $exists: true }, format: 'jpg' });
    return saved;
  } });
  const result = await new Promise((resolve, reject) => {
    media.downloadAiTemplate({ user: { id: 'other' }, params: { id: 'card' } },
      { set() { return this; }, type() { return this; }, send: resolve }, reject);
  });
  assert.deepEqual(result, jpeg);
  assets.create = async () => { throw new Error('save failed'); };
  await assert.rejects(share(jpeg), /save failed/);
  assert.deepEqual([...objects.keys()], [saved.publicId]);
});

function request(handler, id, { view, role = 'host' } = {}) {
  return new Promise((resolve, reject) => {
    handler({ user: { id, role }, params: { id: asset._id }, query: { view } }, { json: resolve }, reject);
  });
}

test('hiding and restoring shared artwork changes only the current account', async () => {
  await request(media.hide, 'original-user');
  assert.deepEqual((await request(media.list, 'original-user')).assets, []);
  assert.deepEqual((await request(media.list, 'original-user', { view: 'all' })).assets, []);
  assert.deepEqual((await request(media.list, 'original-user', { view: 'hidden' })).assets, [asset]);
  assert.deepEqual((await request(media.list, 'new-user')).assets, [asset]);
  assert.equal(destroys, 0);
  await request(media.restore, 'original-user');
  assert.deepEqual((await request(media.list, 'original-user')).assets, [asset]);
});

test('permanent removal protects artwork in use and deletes unused artwork globally', async () => {
  inUse = true;
  await assert.rejects(request(media.remove, 'admin', { role: 'admin' }), { code: 'MEDIA_IN_USE' });
  assert.equal(asset.state, 'active');
  assert.equal(destroys, 0);
  inUse = false;
  await request(media.remove, 'admin', { role: 'admin' });
  assert.equal(destroys, 1);
  assert.deepEqual((await request(media.list, 'new-user')).assets, []);
});
