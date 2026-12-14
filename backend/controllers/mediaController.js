'use strict';

const MediaAsset = require('../models/MediaAsset');
const HiddenMedia = require('../models/HiddenMedia');
const Template = require('../models/Template');
const { deleteStoredAsset, deleteAsset, uploadBaseImage, detectImageType } = require('../services/uploadService');
const storage = require('../services/r2Storage');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { parsePagination, pageMeta } = require('../utils/pagination');
const { importExistingMedia } = require('../services/mediaLibrary');

const list = asyncHandler(async (req, res) => {
  await importExistingMedia();
  const { page, limit, skip } = parsePagination(req.query);
  const hidden = await HiddenMedia.distinct('asset', { user: req.user.id });
  const view = req.query.view;
  const filter = { state: 'active' };
  if (!(view === 'all' && req.user.role === 'admin')) filter.publicId = /^r2\//;
  if (req.query.kind === 'gif') filter.format = 'gif';
  if (req.query.kind === 'image') {
    filter.format = { $ne: 'gif' };
    filter.aiMotion = { $exists: false };
  }
  if (req.query.kind === 'ai-template') filter.aiMotion = { $exists: true };
  if (view === 'hidden') filter._id = { $in: hidden };
  else if (view !== 'all' || req.user.role !== 'admin') filter._id = { $nin: hidden };
  const [assets, total] = await Promise.all([
    MediaAsset.find(filter).select('url name format aiMotion').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    MediaAsset.countDocuments(filter),
  ]);
  res.json({ success: true, assets, pagination: pageMeta(total, page, limit) });
});

const hide = asyncHandler(async (req, res) => {
  const asset = await MediaAsset.exists({ _id: req.params.id, state: 'active' });
  if (!asset) throw new AppError('Library item not found.', 404);
  const key = { user: req.user.id, asset: asset._id };
  try {
    await HiddenMedia.updateOne(key, { $setOnInsert: key }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  res.json({ success: true });
});

const restore = asyncHandler(async (req, res) => {
  await HiddenMedia.deleteOne({ user: req.user.id, asset: req.params.id });
  res.json({ success: true });
});

const remove = asyncHandler(async (req, res) => {
  const asset = await MediaAsset.findOneAndUpdate(
    { _id: req.params.id, state: 'active', reservations: { $not: { $elemMatch: { expiresAt: { $gt: new Date() } } } } },
    { $set: { state: 'deleting' } },
  ).lean();
  if (!asset) {
    if (await MediaAsset.exists({ _id: req.params.id, state: { $ne: 'deleted' } })) {
      throw new AppError('This artwork is being updated. Try again shortly.', 409);
    }
    throw new AppError('Library item is unavailable.', 404);
  }
  try {
    const used = await Template.exists({ $or: [
      { basePublicId: asset.publicId }, { 'layers.publicId': asset.publicId },
    ] });
    if (used) throw new AppError('This artwork is in use. Remove it from saved templates before permanently deleting it.', 409, { code: 'MEDIA_IN_USE' });
    await deleteStoredAsset(asset.publicId);
  } catch (error) {
    await MediaAsset.updateOne({ _id: asset._id, state: 'deleting' }, { $set: { state: 'active' } });
    if (error instanceof AppError) throw error;
    throw new AppError('The storage service could not delete this artwork. Try again.', 502);
  }
  await MediaAsset.updateOne({ _id: asset._id }, { $set: { state: 'deleted' } });
  await HiddenMedia.deleteMany({ asset: asset._id });
  res.json({ success: true });
});

const shareAiTemplate = asyncHandler(async (req, res) => {
  const animation = req.body?.animation || 'none';
  if (!Template.ANIMATIONS.includes(animation) || detectImageType(req.file?.buffer) !== 'jpg') {
    throw new AppError('Choose a valid invitation and GIF motion.', 400);
  }
  try {
    await require('sharp')(req.file.buffer, { limitInputPixels: 1400000 }).raw().toBuffer();
  } catch {
    throw new AppError('The generated invitation could not be read.', 400);
  }
  const asset = await uploadBaseImage(req.file, req.user.id);
  let saved;
  try {
    saved = await MediaAsset.create({
      publicId: asset.publicId, url: asset.url, name: 'AI invitation', format: 'jpg', aiMotion: animation,
    });
  } catch (error) {
    await deleteAsset(asset.publicId);
    throw error;
  }
  res.status(201).json({ success: true, id: saved._id });
});

const downloadAiTemplate = asyncHandler(async (req, res) => {
  const asset = await MediaAsset.findOne({
    _id: req.params.id, state: 'active', aiMotion: { $exists: true }, format: 'jpg',
  }).lean();
  if (!asset) throw new AppError('This AI template is no longer available.', 404);
  const { body } = await storage.read(asset.publicId);
  res.set('Cache-Control', 'no-store').type('image/jpeg').send(body);
});

module.exports = { list, hide, restore, remove, shareAiTemplate, downloadAiTemplate };
