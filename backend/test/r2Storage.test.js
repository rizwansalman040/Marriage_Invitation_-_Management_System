'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const sharp = require('sharp');

const env = {
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET: 'invitation-media',
  R2_ACCESS_KEY_ID: 'b'.repeat(32),
  R2_SECRET_ACCESS_KEY: 'c'.repeat(64),
  R2_PUBLIC_URL: 'https://art.example.test',
  R2_PUBLIC_URL_ALIASES: ['https://pub-old.r2.dev'],
};
require.cache[require.resolve('../config/env')] = { loaded: true, exports: env };

const commands = [];
let requestError;
class Command { constructor(input) { this.input = input; this.name = new.target.name; } }
require.cache[require.resolve('@aws-sdk/client-s3')] = { exports: {
  S3Client: class {
    constructor(options) {
      assert.equal(options.endpoint, `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
      assert.equal(options.region, 'auto');
      assert.equal(options.credentials.accessKeyId, env.R2_ACCESS_KEY_ID);
    }
    async send(command) {
      if (requestError) throw requestError;
      commands.push(command);
      return {};
    }
  },
  PutObjectCommand: class PutObjectCommand extends Command {},
  DeleteObjectCommand: class DeleteObjectCommand extends Command {},
  HeadObjectCommand: class HeadObjectCommand extends Command {},
  GetObjectCommand: class GetObjectCommand extends Command {},
  HeadBucketCommand: class HeadBucketCommand extends Command {},
} };

const r2 = require('../services/r2Storage');
const { storeImage, uploadBaseImage, deleteAsset } = require('../services/uploadService');
const key = 'r2/wedding-invitations/templates/host/asset.png';

test('setting problems are listed without revealing values', () => {
  assert.deepEqual(r2.configProblems(), []);
  const saved = { ...env };
  Object.assign(env, { R2_ACCESS_KEY_ID: 'cfat_abcdef', R2_SECRET_ACCESS_KEY: '', R2_PUBLIC_URL: 'https://x.r2.cloudflarestorage.com', R2_ACCOUNT_ID: 'short' });
  const problems = r2.configProblems().join(' ');
  assert.match(problems, /R2_ACCOUNT_ID must be the 32-character/);
  assert.match(problems, /holds a Cloudflare API token/);
  assert.match(problems, /R2_SECRET_ACCESS_KEY is missing/);
  assert.match(problems, /R2_PUBLIC_URL must be the https public bucket address/);
  assert.doesNotMatch(problems, /cfat_abcdef/);
  Object.assign(env, saved);
});

test('uploads fail clearly while R2 is not configured', async () => {
  const saved = env.R2_BUCKET;
  env.R2_BUCKET = '';
  await assert.rejects(r2.put(key, Buffer.alloc(4), 'image/png'), { code: 'R2_CONFIGURATION' });
  env.R2_BUCKET = saved;
});

test('JPEG and PNG uploads keep the right content type, cache header and public URL', async () => {
  commands.length = 0;
  const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).jpeg().toBuffer();
  const asset = await storeImage(jpeg, 'host', { folder: 'ai-backgrounds' });
  assert.match(asset.publicId, /^r2\/wedding-invitations\/ai-backgrounds\/host\/[0-9a-f-]{36}\.jpg$/);
  assert.equal(asset.url, `${env.R2_PUBLIC_URL}/${asset.publicId}`);
  assert.equal(commands[0].input.ContentType, 'image/jpeg');
  assert.match(commands[0].input.CacheControl, /immutable/);
  assert.equal(commands[0].input.Bucket, env.R2_BUCKET);
  assert.ok(r2.owns(asset.publicId, asset.url));
});

test('an animated GIF is stored byte-for-byte, so the animation survives', async () => {
  commands.length = 0;
  const frame = (background) => sharp({ create: { width: 8, height: 8, channels: 3, background } }).png().toBuffer();
  const gif = await sharp([await frame('red'), await frame('blue')], { join: { animated: true } }).gif({ delay: [100, 100] }).toBuffer();
  const asset = await uploadBaseImage({ buffer: gif }, 'host', { layer: true });
  assert.equal(commands[0].input.ContentType, 'image/gif');
  assert.deepEqual(commands[0].input.Body, gif);
  assert.equal((await sharp(commands[0].input.Body, { pages: -1 }).metadata()).pages, 2);
  assert.match(asset.publicId, /\/layer-media\//);
});

test('fake or oversized files are rejected before storage is touched', async () => {
  commands.length = 0;
  await assert.rejects(storeImage(Buffer.from('<html>not an image at all</html>'), 'host'), { code: 'BAD_FILE_TYPE' });
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5 * 1024 * 1024 + 1)]);
  await assert.rejects(storeImage(big, 'host'), { code: 'FILE_TOO_LARGE' });
  assert.equal(commands.length, 0);
});

test('earlier public addresses still count as owned, unknown ones do not', () => {
  assert.ok(r2.owns(key, `https://pub-old.r2.dev/${key}`));
  assert.ok(!r2.owns(key, `https://evil.example/${key}`));
  assert.ok(!r2.owns('wedding-invitations/legacy-id', 'https://res.cloudinary.com/demo/image/upload/x.png'));
});

test('provider failures become actionable messages without raw details', async () => {
  try {
    for (const [name, code, guidance] of [
      ['AccessDenied', 'R2_PERMISSIONS', /Object Read & Write/],
      ['InvalidAccessKeyId', 'R2_CREDENTIALS', /R2_ACCESS_KEY_ID/],
      ['SignatureDoesNotMatch', 'R2_CREDENTIALS', /SAME R2 API token/],
      ['NoSuchBucket', 'R2_BUCKET_MISSING', /R2_BUCKET/],
    ]) {
      requestError = Object.assign(new Error('private provider diagnostics'), { name });
      await assert.rejects(r2.put(key, Buffer.alloc(4), 'image/png'), (error) => {
        assert.equal(error.code, code);
        assert.match(error.message, guidance);
        assert.doesNotMatch(error.message, /private provider diagnostics|[bc]{32}/);
        return true;
      });
    }
  } finally {
    requestError = undefined;
  }
});

test('deleting skips files from the earlier image service and never throws', async () => {
  commands.length = 0;
  await deleteAsset('wedding-invitations/cards/old-card');
  assert.equal(commands.length, 0);
  await deleteAsset(key);
  assert.equal(commands[0].input.Key, key);
  requestError = Object.assign(new Error('x'), { name: 'AccessDenied' });
  await deleteAsset(key);
  requestError = undefined;
});
