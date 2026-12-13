'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { migrateLegacyMedia } = require('../services/legacyMigration');

const R2 = 'https://art.example.test';
const storage = { owns: (key, url) => typeof key === 'string' && key.startsWith('r2/') && url === `${R2}/${key}` };
const cursor = (rows) => ({ lean: () => ({ cursor: () => (async function* iterate() { yield* rows; }()) }) });

function setup({ apply }) {
  const templates = [
    { _id: 't1', host: 'h1', baseAssetUrl: 'https://res.cloudinary.com/demo/image/upload/v1/bg.jpg', basePublicId: 'wedding-invitations/templates/h1/bg',
      layers: [{ kind: 'gif', url: 'https://res.cloudinary.com/demo/image/upload/v1/spark.gif', publicId: 'wedding-invitations/layer-media/h1/spark' }],
      exportGifUrl: 'https://res.cloudinary.com/demo/image/upload/v1/export.gif', exportGifPublicId: 'wedding-invitations/template-exports/h1/x' },
    { _id: 't2', host: 'h1', baseAssetUrl: `${R2}/r2/wedding-invitations/templates/h1/new.jpg`, basePublicId: 'r2/wedding-invitations/templates/h1/new.jpg' },
    { _id: 't3', host: 'h2', baseAssetUrl: 'https://res.cloudinary.com/demo/image/upload/v1/bg.jpg', basePublicId: 'wedding-invitations/templates/h2/bg' },
  ];
  const invites = [{ _id: 'i1', host: 'h1', gifUrl: 'https://res.cloudinary.com/demo/image/upload/v1/card.gif', cardPublicId: 'wedding-invitations/cards/h1/i1' }];
  const writes = [];
  const fetched = [];
  const registered = [];
  const deps = {
    apply, storage, log: () => {},
    Template: { find: () => cursor(templates), updateOne: async (filter, update) => writes.push(['template', filter._id, update.$set]) },
    FamilyInvite: { find: () => cursor(invites), updateOne: async (filter, update) => writes.push(['invite', filter._id, update.$set]) },
    register: async (asset, name) => registered.push([asset.publicId, name]),
    storeImage: async (bytes, owner, { folder }) => { const key = `r2/wedding-invitations/${folder}/${owner}/${bytes.length}-${registered.length + fetched.length}.bin`; return { url: `${R2}/${key}`, publicId: key }; },
    fetchImpl: async (url) => { fetched.push(url); return { ok: !url.includes('missing'), status: 404, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }; },
  };
  return { deps, writes, fetched, registered };
}

test('a dry run reads files but changes nothing', async () => {
  const { deps, writes, registered } = setup({ apply: false });
  const report = await migrateLegacyMedia(deps);
  assert.equal(writes.length, 0);
  assert.equal(registered.length, 0);
  assert.deepEqual([report.templates, report.invites, report.copied], [2, 1, 0]);
});

test('applying copies each image once, repoints records and keeps the card fingerprint', async () => {
  const { deps, writes, fetched, registered } = setup({ apply: true });
  const report = await migrateLegacyMedia(deps);
  assert.deepEqual([report.templates, report.invites], [2, 1]);
  assert.equal(fetched.filter((url) => url.endsWith('bg.jpg')).length, 1, 'the same legacy file is downloaded once');
  const first = writes.find((write) => write[1] === 't1')[2];
  assert.match(first.baseAssetUrl, /^https:\/\/art\.example\.test\/r2\/wedding-invitations\/templates\/h1\//);
  assert.match(first.layers[0].publicId, /^r2\/wedding-invitations\/layer-media\//);
  assert.equal(first.exportGifUrl, '');
  const invite = writes.find((write) => write[0] === 'invite')[2];
  assert.ok(!('cardFingerprint' in invite));
  assert.match(invite.cardPublicId, /\/cards\/h1\//);
  assert.ok(registered.length >= 2);
  assert.ok(!writes.some((write) => write[1] === 't2'), 'records already in R2 are untouched');
});

test('a file that cannot be downloaded is reported and its record is left alone', async () => {
  const { deps, writes } = setup({ apply: true });
  const original = deps.fetchImpl;
  deps.fetchImpl = async (url) => (url.includes('card.gif') ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } : original(url));
  const report = await migrateLegacyMedia(deps);
  assert.equal(report.failed.length, 1);
  assert.match(report.failed[0].reason, /404/);
  assert.ok(!writes.some((write) => write[0] === 'invite'));
});
