'use strict';

const crypto = require('crypto');
const AppError = require('../utils/AppError');
const { deleteAsset } = require('./uploadService');
const { buildInviteLink } = require('../utils/serializers');
const r2 = require('./r2Storage');

// Bump when the layout below changes so every card is rebuilt the next time it is generated.
const LAYOUT_VERSION = 'v5';
const DEFAULT_COLORS = {
  primary: '#7a1f2b',
  secondary: '#0b6b4f',
  accent: '#c9a227',
  text: '#fff8ec',
  background: '#fdf6e9',
};

const FONT_MAP = Object.freeze({
  classic: { family: 'Georgia', styles: [] },
  elegant: { family: 'Georgia', styles: ['italic'] },
  modern: { family: 'Arial', styles: [] },
  bold: { family: 'Arial', styles: ['bold'] },
});

/**
 * Cleans text drawn on a card: removes control characters and collapses spaces.
 *
 * @param {*} value - Raw text.
 * @param {number} [maxLength=120]
 * @returns {string}
 */
function sanitizeOverlayText(value, maxLength = 120) {
  return String(value === undefined || value === null ? '' : value)
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[%#?\\<>{}|^`[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Converts "#abc" or "#aabbcc" to "aabbcc". */
function toRgbHex(color, fallback) {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  const hex = match ? match[1] : fallback.replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  return full.toLowerCase();
}

/** Normalizes a template's theme colors (works for plain objects and Mongoose docs). */
function normalizeColors(colors) {
  const source = colors && typeof colors.toObject === 'function' ? colors.toObject() : colors || {};
  const out = {};
  Object.keys(DEFAULT_COLORS).forEach((key) => {
    out[key] = toRgbHex(source[key], DEFAULT_COLORS[key]);
  });
  return out;
}

/** Formats the event date as "Saturday, 16 January 2027" (UTC, so the day never shifts). */
function formatEventDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Fingerprint of everything that affects how a card looks. If it is unchanged, the stored
 * file is still correct.
 *
 * @param {object} template - Template (document or lean).
 * @param {string} familyHeadName
 * @param {'gif'|'jpeg'} [format]
 * @returns {string} 24-character hex fingerprint.
 */
function computeFingerprint(template, familyHeadName, format = 'gif') {
  const t = template || {};
  const eventDate = t.eventDate ? new Date(t.eventDate) : null;
  const payload = JSON.stringify([
    LAYOUT_VERSION,
    format,
    String(t._id || ''),
    t.baseAssetUrl || '',
    t.brideName || '',
    t.groomName || '',
    t.eventTitle || '',
    eventDate && !Number.isNaN(eventDate.getTime()) ? eventDate.toISOString() : '',
    t.venue || '',
    t.eventTime || '',
    t.message || '',
    t.animation || 'none',
    t.cardWidth,
    t.cardHeight,
    t.fontStyle || 'classic',
    t.layers ?? null,
    normalizeColors(t.themeColors),
    sanitizeOverlayText(familyHeadName),
  ]);
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

/** Builds the text layers for a card. Names, date and venue are real text, so they are never misspelled by an AI. */
function buildLayers(template, name, link, { dedication = false } = {}) {
  const colors = normalizeColors(template.themeColors);
  const fields = {
    title: template.eventTitle,
    couple: `${template.brideName} & ${template.groomName}`,
    guest: name,
    message: template.message || '',
    date: [formatEventDate(template.eventDate), template.eventTime].filter(Boolean).join(' at '),
    venue: template.venue,
  };
  const fontStyle = FONT_MAP[template.fontStyle] || FONT_MAP.classic;
  const text = (value, y, size, options = {}) => ({
    kind: 'text', text: value, x: 50, y, size, width: 88, font: fontStyle.family,
    italic: fontStyle.styles.includes('italic'), bold: fontStyle.styles.includes('bold'),
    color: `#${colors.text}`, ...options,
  });
  const layers = Array.isArray(template.layers) ? template.layers.map((layer) => ({
    ...layer, text: layer.field ? fields[layer.field] : layer.text,
  })) : [
    text(fields.title, 9, 5.8, { bold: true, color: `#${colors.accent}` }),
    text(fields.couple, 20, 7.4),
    ...(dedication && name ? [text('A special invitation for', 40, 3.2, { italic: true })] : []),
    text(fields.guest, 51, 5, { color: `#${colors.accent}` }),
    ...(template.message ? [text(template.message, 66, 3.2, { italic: true })] : []),
    text(fields.date, 78, 4.2),
    text(fields.venue, 85, 3.4),
  ];
  if (Array.isArray(template.layers) && !template.layers.some((layer) => layer.field === 'guest')) {
    layers.push(text(name, 51, 5, { color: `#${colors.accent}` }));
  }
  if (link) {
    layers.push(text('Open this link to confirm your family', 93, 2.7), text(link, 97, 1.9));
  }
  return { layers, colors };
}

async function storeCard(template, name, link, folder, owner, id, { format = 'gif', contentDisposition } = {}) {
  const { renderCard } = require('./r2CardRenderer');
  const { layers, colors } = buildLayers(template, name, link);
  let rendered;
  try {
    rendered = await renderCard(template, layers, { format, motionColors: [`#${colors.accent}`, '#ffffff'] });
  } catch (error) {
    if (error instanceof AppError) throw error;
    // eslint-disable-next-line no-console
    console.error('[card] rendering failed:', error.name, error.message);
    throw new AppError('The card could not be generated. Check the background image and try again.', 502, { code: 'CARD_RENDER_FAILED' });
  }
  return r2.put(
    `r2/wedding-invitations/${folder}/${owner}/${id}-${crypto.randomUUID()}.${rendered.extension}`,
    rendered.buffer, rendered.contentType, { contentDisposition },
  );
}

/**
 * Makes sure the template's sample export (GIF or JPEG) exists in R2 and is up to date. The file is
 * rendered once and reused until the template changes. Mutates the template (document) and reports
 * whether it changed, so the caller can save it.
 *
 * @param {object} template - Template document (needs _id, host, export* fields).
 * @param {'gif'|'jpeg'} [format]
 * @returns {Promise<boolean>} True when the export fields were updated.
 */
async function ensureTemplateExport(template, format = 'gif') {
  const key = format === 'jpeg' ? 'Jpeg' : 'Gif';
  const urlField = `export${key}Url`;
  const idField = `export${key}PublicId`;
  const printField = `export${key}Fingerprint`;
  const fingerprint = computeFingerprint(template, 'Sample Family', format);
  if (template[urlField] && template[idField] && template[printField] === fingerprint && r2.owns(template[idField], template[urlField])) return false;
  const stored = await storeCard(template, 'Sample Family', '', 'template-exports', template.host, template._id, {
    format, contentDisposition: `attachment; filename="invitation-template.${format === 'jpeg' ? 'jpg' : 'gif'}"`,
  });
  const previous = template[idField];
  template[urlField] = stored.url;
  template[idField] = stored.publicId;
  template[printField] = fingerprint;
  if (previous) await deleteAsset(previous);
  return true;
}

const ensureTemplateGif = (template) => ensureTemplateExport(template, 'gif');

/**
 * Makes sure an invite's cached card matches its inputs. Rebuilds only when the head name or the
 * template (or its look) changed, or when forced. Mutates the invite and reports whether it changed.
 *
 * @param {{familyHeadName: string, gifUrl?: string, cardFingerprint?: string}} invite
 * @param {object} template
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<boolean>} True when gifUrl/cardFingerprint were updated.
 */
async function ensureCard(invite, template, { force = false } = {}) {
  const fingerprint = computeFingerprint(template, invite.familyHeadName);
  if (!force && invite.cardPublicId && invite.gifUrl && invite.cardFingerprint === fingerprint && r2.owns(invite.cardPublicId, invite.gifUrl)) return false;
  const stored = await storeCard(template, invite.familyHeadName, buildInviteLink(invite.inviteToken), 'cards', invite.host, invite._id);
  invite.gifUrl = stored.url;
  invite.cardPublicId = stored.publicId;
  invite.cardFingerprint = fingerprint;
  return true;
}

// Keep a separate invitation object so deleting the link never deletes shared artwork.
async function attachAiCard(invite, asset) {
  const { renderFinishedCard } = require('./r2CardRenderer');
  const { body } = await r2.read(asset.publicId);
  const output = asset.aiMotion === 'none'
    ? { buffer: body, extension: 'jpg', contentType: 'image/jpeg' }
    : await renderFinishedCard(body, asset.aiMotion);
  const saved = await r2.put(
    `r2/wedding-invitations/cards/${invite.host}/${invite._id}-${crypto.randomUUID()}.${output.extension}`,
    output.buffer, output.contentType,
  );
  invite.gifUrl = saved.url;
  invite.cardPublicId = saved.publicId;
}

/** Download links need no rewriting: exports are stored with a download content disposition. */
const toDownloadUrl = (url) => String(url || '');

module.exports = {
  ensureTemplateGif,
  ensureTemplateExport,
  toDownloadUrl,
  computeFingerprint,
  ensureCard,
  attachAiCard,
  buildLayers,
  sanitizeOverlayText,
};
