'use strict';

/**
 * Builds the personalized GIF/image shaadi card for one family head.
 *
 * No image is rendered on our server. Instead we construct a Cloudinary URL that
 * takes the template's base asset and adds text overlays (event title, couple,
 * family head, date, venue) as URL transformations. Cloudinary renders it on
 * first request and caches it on its CDN; GIF animation is preserved.
 *
 * The URL is cached in FamilyInvite.gifUrl and rebuilt only when the fingerprint
 * of its inputs changes (head name, template, or the template's look).
 */

const crypto = require('crypto');

// Bump when the layout below changes so every card is rebuilt once.
const LAYOUT_VERSION = 'v1';
const CARD_WIDTH = 1000; // base is limited to this width (never upscaled)
const TEXT_WIDTH = 880; // overlay text wraps inside this width
const DEFAULT_COLORS = {
  primary: '#7a1f2b',
  secondary: '#0b6b4f',
  accent: '#c9a227',
  text: '#fff8ec',
  background: '#fdf6e9',
};

// Fonts that Cloudinary can render without any setup.
const FONT_MAP = Object.freeze({
  classic: { family: 'Georgia', styles: [] },
  elegant: { family: 'Georgia', styles: ['italic'] },
  modern: { family: 'Arial', styles: [] },
  bold: { family: 'Arial', styles: ['bold'] },
});

// Where each line sits. Offsets are in pixels from the named edge, so the layout
// holds for any image height. Tweak here to restyle every card.
const LAYOUT = Object.freeze({
  title: { gravity: 'north', y: 70, size: 58, bold: true },
  couple: { gravity: 'north', y: 155, size: 74, bold: false },
  guest: { gravity: 'center', y: 30, size: 50, bold: false },
  date: { gravity: 'south', y: 130, size: 42, bold: false },
  venue: { gravity: 'south', y: 60, size: 34, bold: false },
});

/**
 * Cleans text for use inside a Cloudinary text layer.
 * Removes control characters and characters that break layer syntax.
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

/**
 * URL-encodes overlay text. Cloudinary needs commas and slashes encoded twice
 * (%252C, %252F) because they are separators in its URL syntax.
 *
 * @param {string} text - Already sanitized text.
 * @returns {string}
 */
function encodeOverlayText(text) {
  return encodeURIComponent(text).replace(/%2C/gi, '%252C').replace(/%2F/gi, '%252F');
}

/**
 * Converts "#abc" or "#aabbcc" to "aabbcc" (the form Cloudinary expects).
 *
 * @param {string} color
 * @param {string} fallback
 * @returns {string}
 */
function toRgbHex(color, fallback) {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  const hex = match ? match[1] : fallback.replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  return full.toLowerCase();
}

/**
 * Normalizes a template's theme colors (works for plain objects and Mongoose docs).
 *
 * @param {object} [colors]
 * @returns {{primary: string, secondary: string, accent: string, text: string, background: string}}
 */
function normalizeColors(colors) {
  const source = colors && typeof colors.toObject === 'function' ? colors.toObject() : colors || {};
  const out = {};
  Object.keys(DEFAULT_COLORS).forEach((key) => {
    out[key] = toRgbHex(source[key], DEFAULT_COLORS[key]);
  });
  return out;
}

/**
 * Formats the event date as "Saturday, 16 January 2027" (UTC, so the day never shifts).
 *
 * @param {Date|string} value
 * @returns {string}
 */
function formatEventDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Builds one Cloudinary text layer plus its placement.
 *
 * @param {{text: string, family: string, styles: string[], size: number, color: string, gravity: string, y: number}} o
 * @returns {string|null} The URL segment, or null when the text is empty.
 */
function textLayer({ text, family, styles, size, color, gravity, y }) {
  const clean = sanitizeOverlayText(text);
  if (!clean) return null;
  const font = [family, size, ...styles].join('_');
  return (
    `l_text:${font}:${encodeOverlayText(clean)},co_rgb:${color},w_${TEXT_WIDTH},c_fit` +
    `/fl_layer_apply,g_${gravity},y_${y}`
  );
}

/**
 * Fingerprint of everything that affects how the card looks. If it is unchanged,
 * the cached gifUrl is still correct.
 *
 * @param {object} template - Template (document or lean).
 * @param {string} familyHeadName
 * @returns {string} 24-character hex fingerprint.
 */
function computeFingerprint(template, familyHeadName) {
  const t = template || {};
  const eventDate = t.eventDate ? new Date(t.eventDate) : null;
  const payload = JSON.stringify([
    LAYOUT_VERSION,
    String(t._id || ''),
    t.baseAssetUrl || '',
    t.brideName || '',
    t.groomName || '',
    t.eventTitle || '',
    eventDate && !Number.isNaN(eventDate.getTime()) ? eventDate.toISOString() : '',
    t.venue || '',
    t.fontStyle || 'classic',
    normalizeColors(t.themeColors),
    sanitizeOverlayText(familyHeadName),
  ]);
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

/**
 * Builds the personalized card URL for a family head.
 * If the base asset is not a Cloudinary URL, the base URL is returned unchanged.
 *
 * @param {object} template - Template (document or lean) with baseAssetUrl, names, date, venue, colors, fontStyle.
 * @param {string} familyHeadName - E.g. "Mr. & Mrs. Tariq Mahmood & Family".
 * @returns {string} The final image/GIF URL (f_auto, q_auto, width-limited).
 */
function buildCardUrl(template, familyHeadName) {
  const base = String(template.baseAssetUrl || '');
  const marker = '/image/upload/';
  const index = base.indexOf(marker);
  if (!/^https:\/\/res\.cloudinary\.com\//.test(base) || index === -1) return base;

  const prefix = base.slice(0, index + marker.length);
  const rest = base.slice(index + marker.length);

  const colors = normalizeColors(template.themeColors);
  const font = FONT_MAP[template.fontStyle] || FONT_MAP.classic;
  const withBold = (isBold) =>
    isBold && !font.styles.includes('bold') ? [...font.styles, 'bold'] : font.styles;

  const spec = (key, text, color) => ({
    text,
    family: font.family,
    styles: withBold(LAYOUT[key].bold),
    size: LAYOUT[key].size,
    color,
    gravity: LAYOUT[key].gravity,
    y: LAYOUT[key].y,
  });

  const layers = [
    textLayer(spec('title', template.eventTitle, colors.accent)),
    textLayer(spec('couple', `${template.brideName} & ${template.groomName}`, colors.text)),
    textLayer(spec('guest', familyHeadName, colors.accent)),
    textLayer(spec('date', formatEventDate(template.eventDate), colors.text)),
    textLayer(spec('venue', template.venue, colors.text)),
  ].filter(Boolean);

  const chain = [
    `c_limit,w_${CARD_WIDTH}`,
    'e_brightness:-20', // slightly darkens the base so light text stays readable
    ...layers,
    'f_auto,q_auto',
  ].join('/');

  return `${prefix}${chain}/${rest}`;
}

/**
 * Makes sure an invite's cached card matches its inputs. Rebuilds only when the
 * head name or the template (or its look) changed, or when forced.
 * Mutates the invite (document or plain object) and reports whether it changed.
 *
 * @param {{familyHeadName: string, gifUrl?: string, cardFingerprint?: string}} invite
 * @param {object} template
 * @param {{force?: boolean}} [opts]
 * @returns {boolean} True when gifUrl/cardFingerprint were updated.
 */
function ensureCard(invite, template, { force = false } = {}) {
  const fingerprint = computeFingerprint(template, invite.familyHeadName);
  if (!force && invite.gifUrl && invite.cardFingerprint === fingerprint) return false;
  invite.gifUrl = buildCardUrl(template, invite.familyHeadName);
  invite.cardFingerprint = fingerprint;
  return true;
}

/**
 * After a template is edited, refreshes the cached card of every invite that
 * uses it (only those whose fingerprint actually changed).
 *
 * @param {object} template - Lean template object (needs _id and host).
 * @returns {Promise<number>} How many invites were updated.
 */
async function refreshCardsForTemplate(template) {
  // Required lazily to avoid a circular import at load time.
  // eslint-disable-next-line global-require
  const FamilyInvite = require('../models/FamilyInvite');
  const invites = await FamilyInvite.find({ template: template._id, host: template.host })
    .select('familyHeadName cardFingerprint')
    .lean();

  const operations = [];
  invites.forEach((invite) => {
    const fingerprint = computeFingerprint(template, invite.familyHeadName);
    if (invite.cardFingerprint !== fingerprint) {
      operations.push({
        updateOne: {
          filter: { _id: invite._id },
          update: {
            $set: { gifUrl: buildCardUrl(template, invite.familyHeadName), cardFingerprint: fingerprint },
          },
        },
      });
    }
  });

  if (operations.length > 0) await FamilyInvite.bulkWrite(operations, { ordered: false });
  return operations.length;
}

module.exports = {
  buildCardUrl,
  computeFingerprint,
  ensureCard,
  refreshCardsForTemplate,
  sanitizeOverlayText,
  encodeOverlayText,
};
