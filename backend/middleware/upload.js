'use strict';

const multer = require('multer');
const AppError = require('../utils/AppError');

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];

/**
 * Multer keeps the upload in memory (no disk writes), so it can be streamed
 * straight to Cloudflare R2. Only one image, max 5 MB, only gif/png/jpg/webp.
 * (The file's real content is verified again in services/uploadService.js.)
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 30, fieldSize: 20 * 1024 },
  fileFilter(req, file, cb) {
    if (ALLOWED_MIME.includes(file.mimetype) ||
        (file.mimetype === 'application/octet-stream' && /\.gif$/i.test(file.originalname))) return cb(null, true);
    return cb(new AppError('Only GIF, PNG, JPG and WebP images are allowed.', 400, { code: 'BAD_FILE_TYPE' }));
  },
});

/** Accepts an optional single file in the "baseImage" form field. */
const uploadBaseImage = upload.single('baseImage');

const REFERENCE_MIME = ['image/jpeg', 'image/pjpeg', 'image/jpg', 'image/gif'];

/** Accepts an optional single JPG or GIF in the "referenceImage" field (a style reference for the AI). */
const uploadReferenceImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 20, fieldSize: 20 * 1024 },
  fileFilter(req, file, cb) {
    if (REFERENCE_MIME.includes(file.mimetype)) return cb(null, true);
    return cb(new AppError('The reference image must be a JPG or a GIF.', 400, { code: 'BAD_REFERENCE' }));
  },
}).single('referenceImage');

module.exports = { uploadBaseImage, uploadReferenceImage, MAX_BYTES };
