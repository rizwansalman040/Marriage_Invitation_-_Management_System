'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const sharp = require('sharp');

const env = {
  MEDIA_STORAGE: 'r2',
  CLOUDINARY_CLOUD_NAME: 'a'.repeat(32),
  CLOUDINARY_API_KEY: 'b'.repeat(32),
  CLOUDINARY_API_SECRET: 'c'.repeat(64),
};
require.cache[require.resolve('../config/env')] = { loaded: true, exports: env };
const commands = [];
let requestError;
class Command {
  constructor(input) { this.input = input; }
}
require.cache[require.resolve('@aws-sdk/client-s3')] = { exports: {
  S3Client: class {
    constructor(options) {
      assert.equal(options.endpoint, `https://${env.CLOUDINARY_CLOUD_NAME}.r2.cloudflarestorage.com`);
      assert.equal(options.region, 'auto');
      assert.equal(options.credentials.accessKeyId, env.CLOUDINARY_API_KEY);
    }
    async send(command) {
      if (requestError) throw requestError;
      commands.push(command.input);
    }
  },
  PutObjectCommand: Command,
  DeleteObjectCommand: Command,
} };

const publicUrl = 'https://art.example.test';
const r2 = require('../services/r2Storage');
const key = 'r2/wedding-invitations/templates/host/asset.png';

test('missing R2 bucket settings are surfaced instead of uploading to Cloudinary', async () => {
  await assert.rejects(r2.put(key, Buffer.alloc(4), 'image/png'), { code: 'R2_CONFIGURATION' });
});

test('a GIF upload uses the R2 bucket and registers a stable public URL', async () => {
  env.R2_BUCKET = 'invitation-media';
  env.R2_PUBLIC_URL = publicUrl;
  delete require.cache[require.resolve('../services/r2Storage')];
  const storage = require('../services/r2Storage');
  const { uploadBaseImage, deleteStoredAsset } = require('../services/uploadService');
  const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).gif().toBuffer();
  const asset = await uploadBaseImage({ buffer: gif }, 'host', { layer: true });
  assert.ok(storage.owns(asset.publicId, asset.url));
  assert.equal(commands[0].Bucket, env.R2_BUCKET);
  assert.equal(commands[0].ContentType, 'image/gif');
  assert.deepEqual(commands[0].Body, gif);
  await deleteStoredAsset(asset.publicId);
  assert.equal(commands[1].Key, asset.publicId);
  try {
    for (const [name, guidance] of [
      ['AccessDenied', /Object Read & Write/],
      ['InvalidAccessKeyId', /active R2 token/],
      ['SignatureDoesNotMatch', /same R2 token/],
    ]) {
      requestError = Object.assign(new Error('private provider diagnostics'), { name });
      await assert.rejects(storage.put(key, gif, 'image/gif'), (error) => {
        assert.equal(error.code, 'R2_CREDENTIALS');
        assert.match(error.message, guidance);
        assert.doesNotMatch(error.message, /private provider diagnostics/);
        return true;
      });
    }
  } finally {
    requestError = undefined;
  }
});

test('R2 card rendering preserves GIF motion over a still background', async () => {
  const create = (background) => sharp({ create: { width: 24, height: 24, channels: 3, background } }).png().toBuffer();
  const background = await create('black');
  const animation = await sharp([await create('red'), await create('blue')], { join: { animated: true } })
    .gif({ delay: [100, 100] }).toBuffer();
  const layerKey = 'r2/wedding-invitations/layer-media/host/asset.gif';
  const { renderGif } = require('../services/r2CardRenderer');
  const result = await renderGif({ basePublicId: key, cardWidth: 100, cardHeight: 150 }, [
    { kind: 'gif', publicId: layerKey, width: 50, height: 50, x: 50, y: 50 },
    { kind: 'text', text: 'Alex & family', font: 'Arial', color: '#ffffff', size: 10, width: 90, x: 50, y: 90 },
  ], { load: async (id) => id === key ? background : animation });
  const metadata = await sharp(result, { animated: true }).metadata();
  assert.equal(metadata.width, 100);
  assert.equal(metadata.pageHeight, 150);
  assert.ok(metadata.pages > 1);
});
