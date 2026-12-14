'use strict';

const KINDS = ['text', 'image', 'sticker', 'gif'];
const FIELDS = ['', 'title', 'couple', 'guest', 'date', 'venue', 'message'];
const FONTS = ['Arial', 'Georgia'];
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

function parseLayout(raw, owner, trustedMedia) {
  if (typeof raw !== 'string') throw new Error('Card layout must be JSON.');
  const layers = JSON.parse(raw);
  if (layers === null) return null;
  if (!Array.isArray(layers) || layers.length > 16) throw new Error('Use at most 16 card layers.');
  const ids = new Set();
  return layers.map((layer) => {
    if (!layer || !KINDS.includes(layer.kind) || typeof layer.id !== 'string' || !/^[a-z\d-]{1,64}$/i.test(layer.id) || ids.has(layer.id) ||
        !bounded(layer.x, 0, 100) || !bounded(layer.y, 0, 100) || !bounded(layer.width, 5, 100) ||
        !bounded(layer.height, 5, 100) || !bounded(layer.rotation, -180, 180)) {
      throw new Error('A card layer has invalid size, position or rotation.');
    }
    ids.add(layer.id);
    const { id, kind, x, y, width, height, rotation } = layer;
    const common = { id, kind, x, y, width, height, rotation };
    if (kind === 'text') {
      const { text, field, color, font, size, bold, italic } = layer;
      if (typeof text !== 'string' || text.length > 160 || !FIELDS.includes(field) || !FONTS.includes(font) ||
          !/^#[a-f\d]{6}$/i.test(color) || !bounded(size, 1, 20) || typeof bold !== 'boolean' || typeof italic !== 'boolean') {
        throw new Error('A text layer has invalid content or styling.');
      }
      return { ...common, text, field, color, font, size, bold, italic };
    }
    const asset = trustedMedia && trustedMedia.get(layer.url);
    if (!asset || (kind === 'gif' && asset.format !== 'gif')) throw new Error('Choose available artwork from the shared library.');
    return { ...common, url: asset.url, publicId: asset.publicId };
  });
}

module.exports = { parseLayout };
