'use strict';

const env = require('../config/env');
const AppError = require('../utils/AppError');

const useR2 = env.MEDIA_STORAGE === 'r2';
const accountId = env.R2_ACCOUNT_ID || /^(?:https:\/\/)?([a-f0-9]{32})(?:\.r2\.cloudflarestorage\.com\/?$|$)/i
  .exec(env.CLOUDINARY_CLOUD_NAME || '')?.[1];
const accessKeyId = env.R2_ACCESS_KEY_ID || env.CLOUDINARY_API_KEY;
const secretAccessKey = env.R2_SECRET_ACCESS_KEY || env.CLOUDINARY_API_SECRET;
const publicBase = (env.R2_PUBLIC_URL || '').replace(/\/+$/, '');
const isR2Key = (key) => typeof key === 'string' && /^r2\/wedding-invitations\/[a-z\d/_-]+\.(gif|png|jpg|webp)$/i.test(key);
const owns = (key, url) => isR2Key(key) && Boolean(publicBase) && url === `${publicBase}/${key}`;
let client;

const credentialErrors = new Map([
  ['AccessDenied', 'R2 denied access. Give the R2 token Object Read & Write permission for the bucket in R2_BUCKET.'],
  ['InvalidAccessKeyId', 'R2 rejected the Access Key ID. Check that it belongs to an active R2 token in the configured Cloudflare account.'],
  ['SignatureDoesNotMatch', 'R2 rejected the request signature. Copy the Access Key ID and Secret Access Key from the same R2 token into the backend settings.'],
]);

function configuration() {
  const missing = [];
  if (!/^[a-f0-9]{32}$/i.test(accountId || '')) missing.push('R2_ACCOUNT_ID');
  if (!env.R2_BUCKET) missing.push('R2_BUCKET');
  if (!/^https:\/\/[^/?#@]+$/i.test(publicBase) || /\.r2\.cloudflarestorage\.com$/i.test(publicBase)) missing.push('R2_PUBLIC_URL');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (missing.length) throw new AppError(`Cloudflare R2 is missing valid backend settings: ${missing.join(', ')}.`, 503, { code: 'R2_CONFIGURATION' });
  return env.R2_BUCKET;
}

async function request(method, params) {
  const Bucket = configuration();
  const sdk = require('@aws-sdk/client-s3');
  client ||= new sdk.S3Client({
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`, region: 'auto', forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey }, maxAttempts: 2,
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  try {
    return await client.send(new sdk[method]({ Bucket, ...params }), { abortSignal: AbortSignal.timeout(20000) });
  } catch (error) {
    const credentialMessage = credentialErrors.get(error.name);
    if (credentialMessage) throw new AppError(credentialMessage, 502, { code: 'R2_CREDENTIALS' });
    const guidance = error.name === 'NoSuchBucket' ? 'Check the configured R2 bucket name.'
        : 'Check the Cloudflare R2 connection and try again.';
    throw new AppError(`Cloudflare R2 couldn’t complete the file request. ${guidance}`, 502, { code: 'R2_REQUEST_FAILED' });
  }
}

async function put(key, body, type) {
  await request('PutObjectCommand', { Key: key, Body: body, ContentType: type });
  return { url: `${publicBase}/${key}`, publicId: key };
}

async function read(key) {
  const result = await request('GetObjectCommand', { Key: key });
  if (result.ContentLength > 5 * 1024 * 1024) {
    result.Body.destroy?.();
    throw new AppError('An artwork file is larger than 5 MB.', 400);
  }
  return Buffer.from(await result.Body.transformToByteArray());
}

async function remove(key) {
  await request('DeleteObjectCommand', { Key: key });
}

module.exports = { useR2, isR2Key, owns, put, read, remove, checkBucket: () => request('HeadBucketCommand', {}) };
