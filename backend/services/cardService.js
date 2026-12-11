'use strict';

const crypto = require('crypto');
const cloudinary = require('../config/cloudinary');
const AppError = require('../utils/AppError');
const { deleteAsset } = require('./uploadService');
const { buildInviteLink } = require('../utils/serializers');
const r2 = require('./r2Storage');

// Bump when the layout below changes so every card is rebuilt once.
const LAYOUT_VERSION = 'v4';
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
  date: { gravity: 'south', y: 180, size: 42, bold: false },
  venue: { gravity: 'south', y: 115, size: 34, bold: false },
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
function textLayer({ text, family, styles, size, color, gravity, x = 0, y, rotation = 0, maxLength, width = TEXT_WIDTH }) {
  const clean = sanitizeOverlayText(text, maxLength);
  if (!clean) return null;
  const font = [family, size, ...styles].join('_');
  return (
    `l_text:${font}:${encodeOverlayText(clean)},co_rgb:${color},w_${width},c_fit` +
    `${rotation ? `/a_${rotation}` : ''}/fl_layer_apply,g_${gravity},x_${x},y_${y}`
  );
}

function renderLayers(layers, fields, cardWidth, cardHeight) {
  return layers.map((layer) => {
    const width = Math.round(cardWidth * layer.width / 100);
    const height = Math.round(cardHeight * layer.height / 100);
    const x = Math.round(cardWidth * (layer.x - 50) / 100);
    const y = Math.round(cardHeight * (layer.y - 50) / 100);
    const rotation = Math.round(layer.rotation);
    if (layer.kind === 'text') {
      return textLayer({
        text: layer.field ? fields[layer.field] : layer.text,
        family: layer.font,
        styles: [layer.bold && 'bold', layer.italic && 'italic', 'center'].filter(Boolean),
        size: Math.round(cardWidth * layer.size / 100),
        color: layer.color.slice(1),
        gravity: 'center', x, y, rotation, width, maxLength: 160,
      });
    }
    const image = layer.publicId.replaceAll('/', ':');
    return `l_${image},c_fit,w_${width},h_${height}${rotation ? `/a_${rotation}` : ''}/fl_layer_apply,g_center,x_${x},y_${y}`;
  }).filter(Boolean);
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
    t.eventTime || '',
    t.cardWidth,
    t.cardHeight,
    t.fontStyle || 'classic',
    t.layers ?? null,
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
const GIF_MAX_WIDTH = 1000;
const GIF_PIXEL_BUDGET = 45000000; // Cloudinary limit is 50 MP across all frames; keep a margin
const DEFAULT_GIF_FRAMES = 100; // assumed when the real frame count cannot be read
const frameCache = new Map();

/**
 * Reads how many frames the template's animated GIF has (cached), so the card can be
 * sized to stay under Cloudinary's total-pixel limit. Falls back to a safe guess.
 *
 * @param {object} template - Template with layers.
 * @returns {Promise<number>}
 */
async function getGifFrames(template) {
  const gif = Array.isArray(template.layers) ? template.layers.find((l) => l.kind === 'gif' && l.publicId) : null;
  if (!gif) return 1;
  if (frameCache.has(gif.publicId)) return frameCache.get(gif.publicId);
  try {
    const info = await cloudinary.api.resource(gif.publicId, { resource_type: 'image', pages: true });
    const frames = Number(info.pages) || DEFAULT_GIF_FRAMES;
    frameCache.set(gif.publicId, frames);
    return frames;
  } catch {
    return DEFAULT_GIF_FRAMES;
  }
}

function buildCardUrl(template, familyHeadName, inviteLink, options = {}) {
  const base = String(template.baseAssetUrl || '');
  const marker = '/image/upload/';
  const index = base.indexOf(marker);
  if (!/^https:\/\/res\.cloudinary\.com\//.test(base) || index === -1) return base;

  const prefix = base.slice(0, index + marker.length);
  const rest = base.slice(index + marker.length);

  const colors = normalizeColors(template.themeColors);
  const font = FONT_MAP[template.fontStyle] || FONT_MAP.classic;
  const custom = Array.isArray(template.layers);
  const cardWidth = template.cardWidth || CARD_WIDTH;
  const cardHeight = template.cardHeight || 1400;
  const sized = custom || (template.cardWidth && template.cardHeight);
  const scale = sized ? Math.min(cardWidth / 1000, cardHeight / 950) : 1;
  const textWidth = sized ? Math.floor(cardWidth * 0.88) : TEXT_WIDTH;
  const withBold = (isBold) =>
    isBold && !font.styles.includes('bold') ? [...font.styles, 'bold'] : font.styles;

  const spec = (key, text, color) => ({
    text,
    family: font.family,
    styles: withBold(LAYOUT[key].bold),
    size: Math.round(LAYOUT[key].size * scale),
    color,
    gravity: LAYOUT[key].gravity,
    y: Math.round(LAYOUT[key].y * scale),
    width: textWidth,
  });

  const fields = {
    title: template.eventTitle,
    couple: `${template.brideName} & ${template.groomName}`,
    guest: familyHeadName,
    date: [formatEventDate(template.eventDate), template.eventTime].filter(Boolean).join(' at '),
    venue: template.venue,
  };
  const layers = custom ? renderLayers(template.layers, fields, cardWidth, cardHeight) : [
    textLayer(spec('title', template.eventTitle, colors.accent)),
    textLayer(spec('couple', `${template.brideName} & ${template.groomName}`, colors.text)),
    textLayer(spec('guest', familyHeadName, colors.accent)),
    textLayer(spec('date', [formatEventDate(template.eventDate), template.eventTime].filter(Boolean).join(' at '), colors.text)),
    textLayer(spec('venue', template.venue, colors.text)),
  ].filter(Boolean);

  const background = [
    sized ? `c_fill,w_${cardWidth},h_${cardHeight}` : `c_limit,w_${CARD_WIDTH}`,
    'e_brightness:-20',
  ];
  const closing = [
    ...(inviteLink ? [
      textLayer({ text: 'Open this link to confirm your family', family: 'Arial', styles: ['bold'], size: Math.round(27 * scale), color: colors.text, gravity: 'south', y: Math.round(62 * scale), width: textWidth }),
      textLayer({ text: inviteLink, family: 'Arial', styles: [], size: Math.round(19 * scale), color: colors.text, gravity: 'south', y: Math.round(24 * scale), width: textWidth, maxLength: 512 }),
    ] : []),
    'f_gif',
  ];

  // Cloudinary uses the base asset's frames. A GIF over a still base is flattened.
  // Promote the first GIF to the base and put the card background below it.
  const gifIndex = custom && !/\.gif$/i.test(rest)
    ? template.layers.findIndex((layer) => layer.kind === 'gif' && layer.url?.startsWith(prefix))
    : -1;
  const backgroundId = template.basePublicId ||
    /^(?:v\d+\/)?([\w./-]+)\.(?:png|webp|jpe?g)$/i.exec(rest)?.[1];
  if (gifIndex >= 0 && backgroundId && /^[\w./-]+$/.test(backgroundId)) {
    // Cloudinary allows at most 50 megapixels in total across all frames of an animated
    // GIF, and every frame is rendered at the full card size. So cap the card size by the
    // GIF's frame count (all layer positions are percentages, so the look is unchanged).
    const frames = Math.max(1, Number(options.gifFrames) || DEFAULT_GIF_FRAMES);
    const budget = GIF_PIXEL_BUDGET / frames;
    let outWidth = Math.min(cardWidth, GIF_MAX_WIDTH);
    let outHeight = Math.floor((cardHeight * outWidth) / cardWidth);
    if (outWidth * outHeight > budget) {
      outWidth = Math.floor(outWidth * Math.sqrt(budget / (outWidth * outHeight)));
      outHeight = Math.floor((cardHeight * outWidth) / cardWidth);
    }
    if (outWidth < cardWidth) {
      const plain = typeof template.toObject === 'function' ? template.toObject() : template;
      return buildCardUrl({ ...plain, cardWidth: outWidth, cardHeight: outHeight }, familyHeadName, inviteLink, options);
    }
    const gif = template.layers[gifIndex];
    const width = Math.round(cardWidth * gif.width / 100);
    const height = Math.round(cardHeight * gif.height / 100);
    const x = Math.round(cardWidth * (gif.x - 50) / 100);
    const y = Math.round(cardHeight * (gif.y - 50) / 100);
    const rotation = Math.round(gif.rotation);
    const before = renderLayers(template.layers.slice(0, gifIndex), fields, cardWidth, cardHeight);
    const after = renderLayers(template.layers.slice(gifIndex + 1), fields, cardWidth, cardHeight);
    const animation = [
      `c_fit,w_${width},h_${height}`,
      ...(rotation ? [`a_${rotation}`] : []),
      `u_${backgroundId.replaceAll('/', ':')}`,
      ...background,
      ...before,
      `fl_layer_apply,g_center,x_${x},y_${y}`,
      ...after,
      ...closing,
    ].join('/');
    return `${prefix}${animation}/${gif.url.slice(prefix.length)}`;
  }

  const chain = [...background, ...layers, ...closing].join('/');
  return `${prefix}${chain}/${rest}`;
}

function buildTemplateGifDownload(template) {
  const transformed = buildCardUrl(template, 'Sample Family');
  if (!transformed || transformed === template.baseAssetUrl) return '';
  return transformed.replace('/f_gif/', '/f_gif,fl_attachment:invitation-template/');
}

/**
 * Cloudinary's upload API reports only "400 Bad Request" when it cannot load a
 * transformed URL. The real reason is in the x-cld-error header of that URL, so
 * fetch it once (error path only) and append it to the message.
 *
 * @param {Error|object} err - The error thrown by cloudinary.uploader.upload.
 * @param {string} source - The transformation URL that failed.
 * @returns {Promise<string>} Human-readable failure reason.
 */
async function describeCloudinaryFailure(err, source) {
  const base = (err && (err.message || (err.error && err.error.message))) || 'unknown error';
  try {
    const res = await fetch(source, { signal: AbortSignal.timeout(20000) });
    const detail = res.headers.get('x-cld-error');
    if (!res.ok) return `${base} | Cloudinary says: HTTP ${res.status}${detail ? ` - ${detail}` : ''}`;
  } catch {
    // ignore - fall back to the original message
  }
  return base;
}

function renderFailureHelp(reason) {
  if (/too (?:large|many)|file size|dimensions|limit exceeded/i.test(reason)) {
    return 'Use a smaller background or GIF and try again.';
  }
  if (/not found|HTTP 404|missing/i.test(reason)) {
    return 'One of the card images may be missing. Replace it in the editor and try again.';
  }
  if (/timed? out|timeout|HTTP (?:423|429|5\d\d)/i.test(reason)) {
    return 'The image service is busy or unavailable. Please try again shortly.';
  }
  if (/invalid|HTTP 400|transformation/i.test(reason)) {
    return 'The image service rejected the card layout. Try replacing the background or removing a recently added layer.';
  }
  return 'Check that the background and layers still load, then try again.';
}

async function storeR2Card(template, name, link, folder, owner, id) {
  const { renderGif } = require('./r2CardRenderer');
  const colors = normalizeColors(template.themeColors);
  const fields = {
    title: template.eventTitle,
    couple: `${template.brideName} & ${template.groomName}`,
    guest: name,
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
    text(fields.guest, 51, 5, { color: `#${colors.accent}` }),
    text(fields.date, 78, 4.2),
    text(fields.venue, 85, 3.4),
  ];
  if (Array.isArray(template.layers) && !template.layers.some((layer) => layer.field === 'guest')) {
    layers.push(text(name, 51, 5, { color: `#${colors.accent}` }));
  }
  if (link) {
    layers.push(text('Open this link to confirm your family', 93, 2.7), text(link, 97, 1.9));
  }
  let gif;
  try {
    gif = await renderGif(template, layers);
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error('[r2] GIF composition failed:', error.name);
    throw new AppError('The card GIF could not be generated. Check the background and layers and try again.', 502, { code: 'CARD_RENDER_FAILED' });
  }
  return r2.put(`r2/wedding-invitations/${folder}/${owner}/${id}-${crypto.randomUUID()}.gif`, gif, 'image/gif');
}

/**
 * Makes sure the template's downloadable sample GIF exists on Cloudinary and is
 * up to date. The GIF is rendered once, stored, and reused until the template changes.
 * Mutates the template (document) and reports whether it changed, so the caller can save it.
 *
 * @param {object} template - Template document (needs _id, host, export* fields).
 * @returns {Promise<boolean>} True when exportGifUrl/PublicId/Fingerprint were updated.
 */
async function ensureTemplateGif(template) {
  const fingerprint = computeFingerprint(template, 'Sample Family');
  if (template.exportGifUrl && template.exportGifPublicId && template.exportGifFingerprint === fingerprint &&
      (!r2.useR2 || r2.owns(template.exportGifPublicId, template.exportGifUrl))) return false;
  if (r2.useR2) {
    const stored = await storeR2Card(template, 'Sample Family', '', 'template-exports', template.host, template._id);
    const previous = template.exportGifPublicId;
    template.exportGifUrl = stored.url;
    template.exportGifPublicId = stored.publicId;
    template.exportGifFingerprint = fingerprint;
    if (previous) await deleteAsset(previous);
    return true;
  }
  const source = buildCardUrl(template, 'Sample Family', undefined, { gifFrames: await getGifFrames(template) });
  if (!source || source === template.baseAssetUrl) {
    throw new AppError('Replace the template background before exporting this template as a GIF.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
  }
  let card;
  try {
    card = await cloudinary.uploader.upload(source, {
      public_id: `wedding-invitations/template-exports/${template.host}/${template._id}-${crypto.randomUUID()}`,
      resource_type: 'image',
      format: 'gif',
      overwrite: false,
    });
  } catch (err) {
    const reason = await describeCloudinaryFailure(err, source);
    // eslint-disable-next-line no-console
    const guidance = renderFailureHelp(reason);
    console.error('[cloudinary] template GIF export failed:', guidance);
    throw new AppError(`The template GIF could not be generated. ${guidance}`, 502, { code: 'CARD_RENDER_FAILED' });
  }
  const previous = template.exportGifPublicId;
  template.exportGifUrl = card.secure_url;
  template.exportGifPublicId = card.public_id;
  template.exportGifFingerprint = fingerprint;
  if (previous) await deleteAsset(previous);
  return true;
}

/** Turns a stored Cloudinary GIF URL into a link that forces a file download. */
function toDownloadUrl(url) {
  const value = String(url || '');
  return /^https:\/\/res\.cloudinary\.com\//.test(value)
    ? value.replace('/image/upload/', '/image/upload/fl_attachment:invitation-template/') : value;
}

/**
 * Makes sure an invite's cached card matches its inputs. Rebuilds only when the
 * head name or the template (or its look) changed, or when forced.
 * Mutates the invite (document or plain object) and reports whether it changed.
 *
 * @param {{familyHeadName: string, gifUrl?: string, cardFingerprint?: string}} invite
 * @param {object} template
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<boolean>} True when gifUrl/cardFingerprint were updated.
 */
async function ensureCard(invite, template, { force = false } = {}) {
  const fingerprint = computeFingerprint(template, invite.familyHeadName);
  if (!force && invite.cardPublicId && invite.gifUrl && invite.cardFingerprint === fingerprint &&
      (!r2.useR2 || r2.owns(invite.cardPublicId, invite.gifUrl))) return false;
  if (r2.useR2) {
    const stored = await storeR2Card(template, invite.familyHeadName, buildInviteLink(invite.inviteToken), 'cards', invite.host, invite._id);
    invite.gifUrl = stored.url;
    invite.cardPublicId = stored.publicId;
    invite.cardFingerprint = fingerprint;
    return true;
  }
  const source = buildCardUrl(template, invite.familyHeadName, buildInviteLink(invite.inviteToken), { gifFrames: await getGifFrames(template) });
  if (!source || source === template.baseAssetUrl) {
    throw new AppError('Upload a Cloudinary background before generating this card.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
  }
  try {
    const card = await cloudinary.uploader.upload(source, {
      public_id: `wedding-invitations/cards/${invite.host}/${invite._id}-${crypto.randomUUID()}`,
      resource_type: 'image',
      format: 'gif',
      overwrite: false,
    });
    invite.gifUrl = card.secure_url;
    invite.cardPublicId = card.public_id;
  } catch (err) {
    const reason = await describeCloudinaryFailure(err, source);
    // eslint-disable-next-line no-console
    const guidance = renderFailureHelp(reason);
    console.error('[cloudinary] card generation failed:', guidance);
    throw new AppError(`The invitation card could not be generated. ${guidance}`, 502, { code: 'CARD_RENDER_FAILED' });
  }
  invite.cardFingerprint = fingerprint;
  return true;
}

module.exports = {
  buildTemplateGifDownload,
  ensureTemplateGif,
  toDownloadUrl,
  buildCardUrl,
  computeFingerprint,
  ensureCard,
  sanitizeOverlayText,
  encodeOverlayText,
};
