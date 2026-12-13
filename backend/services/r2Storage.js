'use strict';

/**
 * Cloudflare R2 storage (S3-compatible API). The ONLY place that talks to R2.
 *
 * Settings (all server-side, see .env.example):
 *   R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL
 *
 * Guests never touch R2 credentials: the app saves each object's public URL
 * (R2_PUBLIC_URL + key) and browsers load it directly. Object keys contain a random
 * UUID, so a URL is only known to the people the host shares it with.
 */

const env = require('../config/env');
const AppError = require('../utils/AppError');

const KEY_PREFIX = 'r2/wedding-invitations/';
const KEY_PATTERN = /^r2\/wedding-invitations\/[a-z\d/_-]+\.(gif|png|jpg|webp)$/i;
const MAX_READ_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

const isR2Key = (key) => typeof key === 'string' && KEY_PATTERN.test(key);
const publicBase = () => env.R2_PUBLIC_URL;
const publicUrl = (key) => `${publicBase()}/${key}`;
const knownBases = () => [publicBase(), ...env.R2_PUBLIC_URL_ALIASES].filter(Boolean);

/** True when this key is an R2 object of this app and the URL points at it (current or earlier public base). */
const owns = (key, url) => isR2Key(key) && typeof url === 'string' && knownBases().some((base) => url === `${base}/${key}`);

/** Lists what is wrong with the R2 settings (empty list = ready). Never includes secret values. */
function configProblems() {
  const problems = [];
  const looksLikeApiToken = (value) => /^(cfat_|cfut_|cfk_)/i.test(value || '');
  if (!/^[a-f0-9]{32}$/i.test(env.R2_ACCOUNT_ID || '')) problems.push('R2_ACCOUNT_ID must be the 32-character Cloudflare account ID.');
  if (!env.R2_BUCKET) problems.push('R2_BUCKET is missing.');
  if (!env.R2_ACCESS_KEY_ID) problems.push('R2_ACCESS_KEY_ID is missing.');
  else if (looksLikeApiToken(env.R2_ACCESS_KEY_ID)) problems.push('R2_ACCESS_KEY_ID holds a Cloudflare API token. Use the S3 "Access Key ID" shown beside it.');
  if (!env.R2_SECRET_ACCESS_KEY) problems.push('R2_SECRET_ACCESS_KEY is missing.');
  else if (looksLikeApiToken(env.R2_SECRET_ACCESS_KEY)) problems.push('R2_SECRET_ACCESS_KEY holds a Cloudflare API token. Use the S3 "Secret Access Key".');
  if (/\s/.test(env.R2_ACCESS_KEY_ID || '') || /\s/.test(env.R2_SECRET_ACCESS_KEY || '')) problems.push('R2 keys must not contain spaces or line breaks.');
  const base = publicBase();
  if (!/^https:\/\/[^/?#@\s]+$/i.test(base) || /\.r2\.cloudflarestorage\.com$/i.test(base)) {
    problems.push('R2_PUBLIC_URL must be the https public bucket address (https://pub-xxxx.r2.dev or your custom domain), without a trailing slash. It is not the S3 API address.');
  }
  return problems;
}

const isConfigured = () => configProblems().length === 0;

function assertConfigured() {
  const problems = configProblems();
  if (problems.length) {
    throw new AppError(`Cloudflare R2 is not set up correctly. ${problems.join(' ')}`, 503, { code: 'R2_CONFIGURATION' });
  }
}

const providerMessages = new Map([
  ['SignatureDoesNotMatch', ['R2_CREDENTIALS', 'Cloudflare R2 rejected the signature. Copy the Access Key ID and the Secret Access Key from the SAME R2 API token into R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, without quotes or spaces.']],
  ['InvalidAccessKeyId', ['R2_CREDENTIALS', 'Cloudflare R2 does not recognise R2_ACCESS_KEY_ID. Check that the token is active and belongs to the account in R2_ACCOUNT_ID.']],
  ['AccessDenied', ['R2_PERMISSIONS', 'The R2 token is not allowed to do this. Give it Object Read & Write permission on the bucket in R2_BUCKET.']],
  ['Forbidden', ['R2_PERMISSIONS', 'The R2 token is not allowed to do this. Give it Object Read & Write permission on the bucket in R2_BUCKET.']],
  ['NoSuchBucket', ['R2_BUCKET_MISSING', 'The R2 bucket was not found. Check R2_BUCKET and R2_ACCOUNT_ID.']],
  ['RequestTimeTooSkewed', ['R2_CLOCK', 'The server clock is out of sync with Cloudflare. Try again shortly.']],
]);

let client;
let clientKey = '';

function getClient() {
  assertConfigured();
  const key = `${env.R2_ACCOUNT_ID}:${env.R2_ACCESS_KEY_ID}:${env.R2_SECRET_ACCESS_KEY}`;
  if (!client || clientKey !== key) {
    const { S3Client } = require('@aws-sdk/client-s3');
    client = new S3Client({
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      region: 'auto',
      forcePathStyle: true,
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
      maxAttempts: 2,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    clientKey = key;
  }
  return client;
}

/** Turns an SDK error into a safe, actionable AppError. Raw provider responses are never forwarded. */
function toAppError(error) {
  if (error instanceof AppError) return error;
  const status = error?.$metadata?.httpStatusCode;
  const known = providerMessages.get(error?.name) || (status === 403 ? providerMessages.get('AccessDenied') : null);
  // eslint-disable-next-line no-console
  console.error('[r2] request failed:', error?.name || 'Error', status || '', error?.code || '');
  if (known) return new AppError(known[1], 502, { code: known[0] });
  if (error?.name === 'NoSuchKey' || status === 404) return new AppError('The stored image was not found.', 404, { code: 'R2_NOT_FOUND' });
  if (['TimeoutError', 'AbortError'].includes(error?.name)) {
    return new AppError('Cloudflare R2 took too long to answer. Please try again.', 504, { code: 'R2_TIMEOUT' });
  }
  if (['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN'].includes(error?.code)) {
    return new AppError('The server could not reach Cloudflare R2. Check R2_ACCOUNT_ID and the network, then try again.', 502, { code: 'R2_UNREACHABLE' });
  }
  return new AppError('Cloudflare R2 could not complete the file request. Please try again.', 502, { code: 'R2_REQUEST_FAILED' });
}

async function send(commandName, input) {
  const sdk = require('@aws-sdk/client-s3');
  try {
    return await getClient().send(new sdk[commandName]({ Bucket: env.R2_BUCKET, ...input }), { abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    throw toAppError(error);
  }
}

/**
 * Stores an object. The content type is always set from the verified image type so browsers show
 * JPEG and GIF correctly; GIF bytes are stored untouched, which keeps their animation.
 *
 * @param {string} key - Must satisfy isR2Key().
 * @param {Buffer} body
 * @param {string} contentType - E.g. image/jpeg.
 * @param {{contentDisposition?: string}} [options]
 * @returns {Promise<{url: string, publicId: string}>}
 */
async function put(key, body, contentType, { contentDisposition } = {}) {
  if (!isR2Key(key)) throw new AppError('The storage key is not valid.', 500, { code: 'R2_BAD_KEY' });
  await send('PutObjectCommand', {
    Key: key,
    Body: body,
    ContentType: contentType,
    CacheControl: 'public, max-age=31536000, immutable',
    ...(contentDisposition ? { ContentDisposition: contentDisposition } : {}),
  });
  return { url: publicUrl(key), publicId: key };
}

/** Reads an object into memory (max 5 MB, so a bad file cannot exhaust the server). */
async function read(key, { maxBytes = MAX_READ_BYTES } = {}) {
  const result = await send('GetObjectCommand', { Key: key });
  if (result.ContentLength > maxBytes) {
    result.Body.destroy?.();
    throw new AppError('A stored image is larger than 5 MB.', 400, { code: 'R2_TOO_LARGE' });
  }
  return { body: Buffer.from(await result.Body.transformToByteArray()), contentType: result.ContentType };
}

/** Returns { contentType, contentLength } or null when the object does not exist. */
async function head(key) {
  try {
    const result = await send('HeadObjectCommand', { Key: key });
    return { contentType: result.ContentType, contentLength: result.ContentLength };
  } catch (error) {
    if (error.code === 'R2_NOT_FOUND') return null;
    throw error;
  }
}

async function remove(key) {
  if (!isR2Key(key)) return;
  await send('DeleteObjectCommand', { Key: key });
}

const checkBucket = () => send('HeadBucketCommand', {});

module.exports = { KEY_PREFIX, isR2Key, owns, publicUrl, configProblems, isConfigured, put, read, head, remove, checkBucket };
