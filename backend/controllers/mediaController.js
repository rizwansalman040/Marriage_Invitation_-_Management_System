'use strict';

const MediaAsset = require('../models/MediaAsset');
const HiddenMedia = require('../models/HiddenMedia');
const Template = require('../models/Template');
const cloudinary = require('../config/cloudinary');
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
  if (req.query.kind === 'gif') filter.format = 'gif';
  if (req.query.kind === 'image') filter.format = { $ne: 'gif' };
  if (view === 'hidden') filter._id = { $in: hidden };
  else if (view !== 'all' || req.user.role !== 'admin') filter._id = { $nin: hidden };
  const [assets, total] = await Promise.all([
    MediaAsset.find(filter).select('url name format').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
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
    const result = await cloudinary.uploader.destroy(asset.publicId, { resource_type: 'image', invalidate: true });
    if (!['ok', 'not found'].includes(result?.result)) throw new AppError('Cloudinary could not delete this artwork.', 502);
  } catch (error) {
    await MediaAsset.updateOne({ _id: asset._id, state: 'deleting' }, { $set: { state: 'active' } });
    if (error instanceof AppError) throw error;
    throw new AppError('Cloudinary could not delete this artwork. Try again.', 502);
  }
  await MediaAsset.updateOne({ _id: asset._id }, { $set: { state: 'deleted' } });
  await HiddenMedia.deleteMany({ asset: asset._id });
  res.json({ success: true });
});

module.exports = { list, hide, restore, remove };
