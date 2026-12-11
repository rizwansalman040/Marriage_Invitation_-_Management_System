'use strict';

const MediaAsset = require('../models/MediaAsset');
const Template = require('../models/Template');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { randomUUID } = require('node:crypto');
const r2 = require('./r2Storage');

const formatOf = (url) => /\.(gif|png|jpe?g|webp)$/i.exec(url || '')?.[1].toLowerCase();

async function registerMedia({ publicId, url }, name) {
  const format = formatOf(url);
  const prefix = `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`;
  if (!format || (!r2.owns(publicId, url) && (!/^[a-z\d_/-]+$/i.test(publicId || '') || !url.startsWith(prefix)))) return;
  const fields = { publicId, url, name: String(name || 'Uploaded artwork').slice(0, 120), format };
  try {
    await MediaAsset.updateOne({ publicId }, { $setOnInsert: fields }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

let importPromise;
function importExistingMedia() {
  if (!importPromise) {
    importPromise = (async () => {
      const templates = Template.find().select('basePublicId baseAssetUrl layers').lean().cursor();
      for await (const template of templates) {
        await registerMedia({ publicId: template.basePublicId, url: template.baseAssetUrl }, 'Template background');
        for (const layer of template.layers || []) {
          await registerMedia({ publicId: layer.publicId, url: layer.url }, layer.kind === 'gif' ? 'GIF layer' : 'Layer artwork');
        }
      }
    })().catch((error) => {
      importPromise = undefined;
      throw error;
    });
  }
  return importPromise;
}

async function saveWithMedia(backgroundId, layers, save) {
  const ids = [...new Set([backgroundId, ...(layers || []).map((layer) => layer.publicId)].filter(Boolean))];
  if (!ids.length) return save();
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + 120_000);
  try {
    const result = await MediaAsset.updateMany(
      { publicId: { $in: ids }, state: 'active' },
      { $push: { reservations: { token, expiresAt } } }
    );
    if (result.matchedCount !== ids.length) {
      throw new AppError('Some artwork is no longer available. Select it again from the library.', 409);
    }
    return await save();
  } finally {
    await MediaAsset.updateMany(
      { publicId: { $in: ids }, 'reservations.token': token },
      { $pull: { reservations: { token } } }
    ).catch(() => {});
  }
}

module.exports = { registerMedia, importExistingMedia, saveWithMedia };
