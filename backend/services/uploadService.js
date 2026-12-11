'use strict';

const { randomUUID } = require('node:crypto');
const cloudinary = require('../config/cloudinary');
const AppError = require('../utils/AppError');
const r2 = require('./r2Storage');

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
 * Uploads a template's base image/GIF to Cloudinary using upload_stream
 * (the file never touches disk).
 *
 * @param {{buffer: Buffer}} file - Multer memory file.
 * @param {string|import('mongoose').Types.ObjectId} hostId - Owner, used for the folder name.
 * @returns {Promise<{url: string, publicId: string}>} HTTPS URL and Cloudinary public id.
 * @throws {AppError} 400 for a corrupt/unsupported file, 502 when Cloudinary fails.
 */
async function uploadBaseImage(file, hostId, { layer = false } = {}) {
  const format = file && detectImageType(file.buffer);
  if (!format) {
    throw new AppError('That file is not a valid GIF, PNG, JPG or WebP image.', 400, { code: 'BAD_FILE_TYPE' });
  }
  if (r2.useR2) {
    const folder = layer ? 'layer-media' : 'templates';
    return r2.put(`r2/wedding-invitations/${folder}/${hostId}/${randomUUID()}.${format}`, file.buffer, `image/${format === 'jpg' ? 'jpeg' : format}`);
  }

  try {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          ...(layer
            ? { public_id: `wedding-invitations/layer-media/${hostId}/${randomUUID()}` }
            : { folder: `wedding-invitations/templates/${hostId}` }),
          resource_type: 'image',
          allowed_formats: ['gif', 'png', 'jpg', 'jpeg', 'webp'],
          unique_filename: true,
          overwrite: false,
        },
        (err, uploaded) => (err ? reject(err) : resolve(uploaded))
      );
      stream.end(file.buffer);
    });
    return { url: result.secure_url, publicId: result.public_id };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[cloudinary] upload failed:', err.message || err);
    throw new AppError('The image could not be uploaded right now. Please try again.', 502, { code: 'UPLOAD_FAILED' });
  }
}

/**
 * Deletes an asset from Cloudinary. Never throws: a failed cleanup must not
 * break the request that triggered it. Empty ids (sample assets) are ignored.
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
    console.warn('[cloudinary] could not delete asset:', publicId, err.message || err);
  }
}

async function deleteStoredAsset(publicId) {
  if (r2.isR2Key(publicId)) return r2.remove(publicId);
  if (r2.useR2) return;
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
  if (!['ok', 'not found'].includes(result?.result)) throw new AppError('Cloudinary could not delete this artwork.', 502);
}

module.exports = { uploadBaseImage, deleteAsset, deleteStoredAsset, detectImageType };
