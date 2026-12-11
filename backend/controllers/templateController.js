'use strict';

const Template = require('../models/Template');
const FamilyInvite = require('../models/FamilyInvite');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { toTemplateDTO } = require('../utils/serializers');
const { uploadBaseImage, deleteAsset, detectImageType } = require('../services/uploadService');
const { parseLayout } = require('../utils/cardLayout');
const env = require('../config/env');
const mongoose = require('mongoose');
const MediaAsset = require('../models/MediaAsset');
const { registerMedia, importExistingMedia, saveWithMedia } = require('../services/mediaLibrary');
const { ensureTemplateGif, toDownloadUrl } = require('../services/cardService');
const r2 = require('../services/r2Storage');
const { generateBackground: createAiBackground } = require('../services/aiBackground');

const SIMPLE_FIELDS = ['brideName', 'groomName', 'eventTitle', 'venue', 'eventDate', 'fontStyle', 'eventTime', 'mapUrl', 'cardWidth', 'cardHeight'];
const COLOR_KEYS = ['primary', 'secondary', 'accent', 'text', 'background'];

/**
 * Picks the editable template fields from a validated request body.
 *
 * @param {object} body - req.body after validation.
 * @returns {{fields: object, colors: object|null, hasDeadline: boolean, deadline: Date|undefined}}
 */
async function pickTemplateInput(body, owner) {
  const fields = {};
  SIMPLE_FIELDS.forEach((key) => {
    if (body[key] !== undefined) fields[key] = body[key];
  });
  if (body.layers !== undefined) {
    let submitted;
    try {
      submitted = JSON.parse(body.layers);
    } catch (error) {
      throw new AppError('Invalid card layout JSON.', 400, { code: 'INVALID_LAYOUT' });
    }
    const urls = Array.isArray(submitted) ? submitted.slice(0, 16).map((layer) => layer?.url).filter((url) => typeof url === 'string') : [];
    if (urls.length) await importExistingMedia();
    const assets = urls.length ? await MediaAsset.find({
      state: 'active', url: { $in: urls }, ...(r2.useR2 ? { publicId: /^r2\// } : {}),
    }).lean() : [];
    try {
      fields.layers = parseLayout(body.layers, owner, env.CLOUDINARY_CLOUD_NAME, new Map(assets.map((asset) => [asset.url, asset])));
    } catch (error) {
      throw new AppError(error.message, 400, { code: 'INVALID_LAYOUT' });
    }
  }

  let colors = null;
  if (body.themeColors && typeof body.themeColors === 'object') {
    colors = {};
    COLOR_KEYS.forEach((key) => {
      if (typeof body.themeColors[key] === 'string') colors[key] = body.themeColors[key];
    });
  }

  const hasDeadline = body.rsvpDeadline !== undefined;
  return { fields, colors, hasDeadline, deadline: body.rsvpDeadline || undefined };
}

async function resolveBackground(req) {
  const { backgroundAssetId } = req.body;
  if (req.file) {
    if (detectImageType(req.file.buffer) === 'gif') {
      throw new AppError('Use the GIF uploader to add an animated layer.', 400, { code: 'BACKGROUND_IMAGE_REQUIRED' });
    }
    const asset = await uploadBaseImage(req.file, req.user.id);
    try {
      await registerMedia(asset, req.file.originalname);
    } catch (error) {
      await deleteAsset(asset.publicId);
      throw error;
    }
    return asset;
  }
  if (!backgroundAssetId) return null;
  if (typeof backgroundAssetId !== 'string' || !mongoose.isObjectIdOrHexString(backgroundAssetId)) {
    throw new AppError('Invalid background selection.', 400);
  }
  const asset = await MediaAsset.findOne({
    _id: backgroundAssetId, state: 'active', format: { $ne: 'gif' }, ...(r2.useR2 ? { publicId: /^r2\// } : {}),
  }).lean();
  if (!asset) throw new AppError('This background is no longer available.', 404);
  return asset;
}

/**
 * GET /api/host/templates - the host's templates, newest first.
 * Input: ?page, ?limit (max 50). Output: 200 { success, templates, pagination }.
 */
const listTemplates = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { host: req.user.id };
  const [items, total] = await Promise.all([
    Template.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Template.countDocuments(filter),
  ]);
  res.json({ success: true, templates: items.map(toTemplateDTO), pagination: pageMeta(total, page, limit) });
});

/**
 * GET /api/host/templates/:id - one of the host's templates.
 * Output: 200 { success, template }; 404 when it is not theirs.
 */
const getTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findOne({ _id: req.params.id, host: req.user.id }).lean();
  if (!template) throw new AppError('Template not found.', 404, { code: 'NOT_FOUND' });
  res.json({ success: true, template: toTemplateDTO(template) });
});

/**
 * POST /api/host/templates - creates a template with its base image/GIF.
 * Input: multipart/form-data with file field "baseImage" (required, max 5 MB) plus
 * brideName, groomName, eventTitle, eventDate, venue, fontStyle?, rsvpDeadline?,
 * themeColors[primary|secondary|accent|text|background]?.
 * Output: 201 { success, template }.
 */
const createTemplate = asyncHandler(async (req, res) => {
  const { fields, colors, hasDeadline, deadline } = await pickTemplateInput(req.body, req.user.id);
  const asset = await resolveBackground(req);
  if (!asset) throw new AppError('Please choose a base image or GIF.', 400, { code: 'FILE_REQUIRED' });

  const template = await saveWithMedia(asset.publicId, fields.layers, () => Template.create({
    ...fields,
    ...(colors ? { themeColors: colors } : {}),
    ...(hasDeadline && deadline ? { rsvpDeadline: deadline } : {}),
    host: req.user.id,
    baseAssetUrl: asset.url,
    basePublicId: asset.publicId,
  }));
  res.status(201).json({ success: true, template: toTemplateDTO(template) });
});

/**
 * PUT /api/host/templates/:id - edits a template (any subset of fields; send a new
 * "baseImage" file to replace the image).
 * Output: 200 { success, template }; 404 when it is not theirs.
 */
const updateTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findOne({ _id: req.params.id, host: req.user.id });
  if (!template) throw new AppError('Template not found.', 404, { code: 'NOT_FOUND' });

  const { fields, colors, hasDeadline, deadline } = await pickTemplateInput(req.body, req.user.id);
  template.set(fields);
  if (colors) Object.entries(colors).forEach(([key, value]) => template.set(`themeColors.${key}`, value));
  if (hasDeadline) template.set('rsvpDeadline', deadline);

  if (req.file || req.body.backgroundAssetId || template.isModified('layers')) await importExistingMedia();
  const asset = await resolveBackground(req);
  if (asset) {
    template.baseAssetUrl = asset.url;
    template.basePublicId = asset.publicId;
  }

  await saveWithMedia(asset?.publicId, fields.layers, () => template.save());
  res.json({ success: true, template: toTemplateDTO(template) });
});

/**
 * DELETE /api/host/templates/:id - deletes a template and its image.
 * Refused with 409 while family invitations still use it.
 * Output: 200 { success, message }; 404 when it is not theirs.
 */
const deleteTemplate = asyncHandler(async (req, res) => {
  const template = await Template.findOne({ _id: req.params.id, host: req.user.id });
  if (!template) throw new AppError('Template not found.', 404, { code: 'NOT_FOUND' });

  const inUse = await FamilyInvite.countDocuments({ host: req.user.id, template: template._id });
  if (inUse > 0) {
    throw new AppError(
      `This template is used by ${inUse} family invitation${inUse === 1 ? '' : 's'}. Delete or move them first.`,
      409,
      { code: 'TEMPLATE_IN_USE' }
    );
  }

  await importExistingMedia();
  await template.deleteOne();
  await deleteAsset(template.exportGifPublicId);
  res.json({ success: true, message: 'Template deleted.' });
});

const uploadLayer = asyncHandler(async (req, res) => {
  const isGif = detectImageType(req.file?.buffer) === 'gif';
  if (req.body.kind === 'gif' && !isGif) {
    throw new AppError('Choose a valid GIF file.', 400, { code: 'GIF_REQUIRED' });
  }
  if (['image', 'sticker'].includes(req.body.kind) && isGif) {
    throw new AppError('Upload animated GIFs in the GIF section.', 400, { code: 'GIF_UPLOAD_REQUIRED' });
  }
  const asset = await uploadBaseImage(req.file, req.user.id, { layer: true });
  try {
    await registerMedia(asset, req.file.originalname);
  } catch (error) {
    await deleteAsset(asset.publicId);
    throw error;
  }
  const { url } = asset;
  res.status(201).json({ success: true, url });
});

const getGifDownload = asyncHandler(async (req, res) => {
  const template = await Template.findOne({ _id: req.params.id, host: req.user.id });
  if (!template) throw new AppError('Template not found.', 404, { code: 'NOT_FOUND' });
  // Render the GIF once, store it on Cloudinary, and reuse it until the template changes.
  const changed = await ensureTemplateGif(template);
  if (changed) {
    await Template.updateOne({ _id: template._id }, {
      $set: {
        exportGifUrl: template.exportGifUrl,
        exportGifPublicId: template.exportGifPublicId,
        exportGifFingerprint: template.exportGifFingerprint,
      },
    });
  }
  res.set('Cache-Control', 'no-store').json({ url: toDownloadUrl(template.exportGifUrl) });
});

/**
 * POST /api/host/templates/ai-background - creates a free AI background preview.
 * Input: JSON { style, eventTitle?, notes?, cardWidth?, cardHeight? }.
 * Output: 200 { success, image } where image is a JPEG data URL. Nothing is stored yet.
 */
const generateBackground = asyncHandler(async (req, res) => {
  const buffer = await createAiBackground(req.body);
  res.set('Cache-Control', 'no-store').json({ success: true, image: `data:image/jpeg;base64,${buffer.toString('base64')}` });
});

module.exports = { generateBackground, listTemplates, getTemplate, createTemplate, updateTemplate, deleteTemplate, uploadLayer, getGifDownload };
