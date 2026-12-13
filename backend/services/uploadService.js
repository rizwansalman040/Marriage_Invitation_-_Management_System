'use strict';

const { randomUUID } = require('node:crypto');
const AppError = require('../utils/AppError');
const r2 = require('./r2Storage');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CONTENT_TYPES = Object.freeze({ gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' });

/**
 * Identifies an image by its first bytes (the declared MIME type can be faked).
 *
 * @param {Buffer} buf
 * @returns {'gif'|'png'|'jpg'|'webp'|null}
 */
function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Stores image bytes in R2 under a fresh random key. The type and size are checked from the
 * bytes themselves, and the object is saved with the matching content type.
 *
 * @param {Buffer} buffer
 * @param {string|import('mongoose').Types.ObjectId} ownerId - Folder owner (host id).
 * @param {{folder?: 'templates'|'layer-media'|'ai-backgrounds'}} [options]
 * @returns {Promise<{url: string, publicId: string}>}
 */
async function storeImage(buffer, ownerId, { folder = 'templates' } = {}) {
  const format = detectImageType(buffer);
  if (!format) throw new AppError('That file is not a valid GIF, PNG, JPG or WebP image.', 400, { code: 'BAD_FILE_TYPE' });
  if (buffer.length > MAX_IMAGE_BYTES) throw new AppError('That image is larger than 5 MB.', 400, { code: 'FILE_TOO_LARGE' });
  return r2.put(`r2/wedding-invitations/${folder}/${ownerId}/${randomUUID()}.${format}`, buffer, CONTENT_TYPES[format]);
}

/**
 * Uploads a template background (or layer artwork) from a multer memory file.
 *
 * @param {{buffer: Buffer}} file
 * @param {string|import('mongoose').Types.ObjectId} hostId
 * @param {{layer?: boolean}} [options]
 * @returns {Promise<{url: string, publicId: string}>}
 */
async function uploadBaseImage(file, hostId, { layer = false } = {}) {
  return storeImage(file?.buffer, hostId, { folder: layer ? 'layer-media' : 'templates' });
}

/**
 * Deletes a stored object. Never throws: a failed cleanup must not break the request that
 * triggered it. Files from the earlier image service are deliberately left in place.
 *
 * @param {string} publicId
 * @returns {Promise<void>}
 */
async function deleteAsset(publicId) {
  if (!publicId) return;
  try {
    await deleteStoredAsset(publicId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[storage] could not delete asset:', publicId, err.code || err.message);
  }
}

async function deleteStoredAsset(publicId) {
  if (r2.isR2Key(publicId)) await r2.remove(publicId);
}

module.exports = { uploadBaseImage, storeImage, deleteAsset, deleteStoredAsset, detectImageType, MAX_IMAGE_BYTES, CONTENT_TYPES };
