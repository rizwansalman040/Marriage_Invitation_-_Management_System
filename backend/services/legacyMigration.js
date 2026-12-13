'use strict';

/**
 * Copies images that still live in the previous image service into Cloudflare R2 and repoints the
 * database records. Safe to run more than once: anything already in R2 is skipped. Originals are
 * never deleted. Defaults to a dry run.
 */

const LEGACY_HOST = /^https:\/\/res\.cloudinary\.com\//;
const MAX_BYTES = 5 * 1024 * 1024;

const isLegacy = (url, key, storage) => typeof url === 'string' && LEGACY_HOST.test(url) && !storage.owns(key, url);

/**
 * @param {object} deps
 * @param {object} deps.Template - Mongoose model.
 * @param {object} deps.FamilyInvite - Mongoose model.
 * @param {Function} deps.register - registerMedia(asset, name) from the media library.
 * @param {object} deps.storage - r2Storage (owns).
 * @param {Function} deps.storeImage - uploadService.storeImage(buffer, ownerId, {folder}).
 * @param {Function} [deps.fetchImpl]
 * @param {boolean} [deps.apply=false] - Write changes. Without it, only counts what would change.
 * @param {Function} [deps.log]
 * @returns {Promise<{templates: number, invites: number, copied: number, failed: Array<{where: string, url: string, reason: string}>}>}
 */
async function migrateLegacyMedia({ Template, FamilyInvite, register, storage, storeImage, fetchImpl = fetch, apply = false, log = () => {} }) {
  const report = { templates: 0, invites: 0, copied: 0, failed: [] };
  const copies = new Map();

  async function copy(url, owner, folder, where) {
    if (copies.has(url)) return copies.get(url);
    const task = (async () => {
      try {
        const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > MAX_BYTES) throw new Error('larger than 5 MB');
        if (!apply) return { url: `(dry run) ${url}`, publicId: '' };
        const stored = await storeImage(bytes, owner, { folder });
        report.copied += 1;
        return stored;
      } catch (error) {
        report.failed.push({ where, url, reason: error.message });
        return null;
      }
    })();
    copies.set(url, task);
    return task;
  }

  const templates = Template.find().lean().cursor();
  for await (const template of templates) {
    const update = {};
    const where = `template ${template._id}`;
    if (isLegacy(template.baseAssetUrl, template.basePublicId, storage)) {
      const stored = await copy(template.baseAssetUrl, template.host, 'templates', where);
      if (stored) {
        update.baseAssetUrl = stored.url;
        update.basePublicId = stored.publicId;
        if (apply) await register(stored, 'Migrated background');
      }
    }
    if (Array.isArray(template.layers)) {
      const layers = [];
      for (const layer of template.layers) {
        if (layer?.url && isLegacy(layer.url, layer.publicId, storage)) {
          const stored = await copy(layer.url, template.host, 'layer-media', where);
          if (stored) {
            layers.push({ ...layer, url: stored.url, publicId: stored.publicId });
            if (apply) await register(stored, layer.kind === 'gif' ? 'Migrated GIF layer' : 'Migrated artwork');
            continue;
          }
        }
        layers.push(layer);
      }
      if (JSON.stringify(layers) !== JSON.stringify(template.layers)) update.layers = layers;
    }
    // Sample exports are cheap to rebuild: clear them and they are rendered into R2 on the next download.
    if (isLegacy(template.exportGifUrl, template.exportGifPublicId, storage)) {
      Object.assign(update, { exportGifUrl: '', exportGifPublicId: '', exportGifFingerprint: '' });
    }
    if (Object.keys(update).length) {
      report.templates += 1;
      log(`${apply ? 'updating' : 'would update'} ${where}: ${Object.keys(update).join(', ')}`);
      if (apply) await Template.updateOne({ _id: template._id }, { $set: update });
    }
  }

  const invites = FamilyInvite.find({ gifUrl: { $regex: '^https://res\\.cloudinary\\.com/' } }).lean().cursor();
  for await (const invite of invites) {
    if (!isLegacy(invite.gifUrl, invite.cardPublicId, storage)) continue;
    const where = `invite ${invite._id}`;
    const stored = await copy(invite.gifUrl, invite.host, 'cards', where);
    if (!stored) continue;
    report.invites += 1;
    log(`${apply ? 'updating' : 'would update'} ${where}: gifUrl`);
    // The fingerprint is kept, so the card is not re-rendered unless the family or template changes.
    if (apply) await FamilyInvite.updateOne({ _id: invite._id }, { $set: { gifUrl: stored.url, cardPublicId: stored.publicId } });
  }
  return report;
}

module.exports = { migrateLegacyMedia };
