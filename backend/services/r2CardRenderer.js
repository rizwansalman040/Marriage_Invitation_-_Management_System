'use strict';

/**
 * Draws invitation cards with sharp: background + text/artwork layers (+ optional built-in
 * motion), then encodes a real GIF (animated when the card has motion) or a real JPEG.
 */

const { createHash } = require('node:crypto');
const r2 = require('./r2Storage');
const AppError = require('../utils/AppError');

const escapeMarkup = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
const maxPixels = 25_000_000;
const ANIMATED_WIDTH = 720; // animated cards are rendered smaller so the GIF stays light on phones
const ANIMATION_FRAMES = 20;
const ANIMATION_DELAY_MS = 160;
const LEGACY_HOST = /^https:\/\/res\.cloudinary\.com\//;

/** Small seeded random generator so the same template always gets the same sparkle positions. */
function seededRandom(text) {
  let state = createHash('sha256').update(String(text)).digest().readUInt32LE(0);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * SVG for one frame of the built-in motion. The loop is seamless: every motion repeats
 * exactly once over the frame count.
 *
 * @param {'sparkle'|'petals'} kind
 * @param {{width: number, height: number, index: number, frames: number, seed: string, colors: string[]}} o
 * @returns {string}
 */
function motionSvg(kind, { width, height, index, frames, seed, colors }) {
  const random = seededRandom(`${kind}:${seed}`);
  const progress = index / frames;
  const shapes = [];
  if (kind === 'sparkle') {
    for (let i = 0; i < 34; i += 1) {
      const x = random() * width;
      const y = random() * height;
      const r = (0.007 + random() * 0.016) * width;
      const phase = random();
      const color = colors[i % colors.length];
      const glow = Math.max(0, Math.sin(2 * Math.PI * (progress + phase))) ** 2;
      const opacity = (0.1 + 0.9 * glow).toFixed(3);
      const k = r * 0.2;
      shapes.push(`<path fill="${color}" opacity="${opacity}" d="M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z"/>`);
      shapes.push(`<circle cx="${x}" cy="${y}" r="${(r * 0.18).toFixed(2)}" fill="#ffffff" opacity="${opacity}"/>`);
    }
  } else {
    for (let i = 0; i < 16; i += 1) {
      const x0 = random() * width;
      const y0 = random() * height;
      const size = (0.014 + random() * 0.018) * width;
      const phase = random();
      const sway = (0.02 + random() * 0.03) * width;
      const y = (y0 + height * progress) % height;
      const x = x0 + sway * Math.sin(2 * Math.PI * (progress + phase));
      const angle = 360 * (progress + phase);
      const color = colors[i % colors.length];
      shapes.push(`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(size * 0.55).toFixed(1)}" ry="${(size * 0.9).toFixed(1)}" fill="${color}" opacity="0.8" transform="rotate(${angle.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes.join('')}</svg>`;
}

/**
 * Loads an image for rendering: from R2 by key. Records saved before the move to R2 still point at
 * the earlier image service; those are fetched once over HTTPS so cards keep rendering until the
 * file is migrated (see scripts/migrate-legacy-media.js).
 */
async function defaultLoad(key, url) {
  if (r2.isR2Key(key)) return (await r2.read(key)).body;
  if (typeof url === 'string' && LEGACY_HOST.test(url)) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' });
    const size = Number(response.headers.get('content-length')) || 0;
    if (!response.ok || size > 5 * 1024 * 1024) throw new AppError('An older image could not be loaded. Upload the background again.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 5 * 1024 * 1024) throw new AppError('An older image is larger than 5 MB. Upload the background again.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
    return bytes;
  }
  throw new AppError('Upload the background image again before generating this card.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
}

/**
 * Renders a card.
 *
 * @param {object} template - baseAssetUrl/basePublicId, cardWidth/cardHeight, animation, themeColors.
 * @param {Array<object>} layers - Text/image/gif layers (percent coordinates).
 * @param {{format?: 'gif'|'jpeg', load?: Function, motionColors?: string[]}} [options]
 * @returns {Promise<{buffer: Buffer, contentType: string, extension: string, frames: number}>}
 */
async function renderCard(template, layers, { format = 'gif', background, brightness = 0.8, load = defaultLoad, motionColors = ['#ffe9a8', '#ffffff'] } = {}) {
  const sharp = require('sharp');
  const motion = format === 'gif' && ['sparkle', 'petals'].includes(template.animation) ? template.animation : null;
  const fullWidth = template.cardWidth || 1000;
  const fullHeight = template.cardHeight || 1400;
  const animated = motion || (format === 'gif' && layers.some((item) => item.kind === 'gif'));
  const width = animated ? Math.min(fullWidth, ANIMATED_WIDTH) : fullWidth;
  const height = Math.round(fullHeight * width / fullWidth);
  const image = (input, options = {}) => sharp(input, { limitInputPixels: maxPixels, ...options });
  const media = new Map();

  async function loadImage(key, url) {
    if (!media.has(key)) {
      const input = background && key === template.basePublicId ? background : await load(key, url);
      const info = await image(input).metadata();
      const delays = Array.from({ length: info.pages || 1 }, (_, index) => Math.max(20, info.delay?.[index] || 100));
      media.set(key, { input, delays, duration: delays.reduce((sum, delay) => sum + delay, 0) });
    }
    return media.get(key);
  }

  function frameAt(asset, time) {
    let remaining = time % asset.duration;
    return asset.delays.findIndex((delay) => (remaining -= delay) < 0);
  }

  async function position(input, x, y) {
    const { width: w, height: h } = await image(input).metadata();
    const left = Math.round(x - w / 2);
    const top = Math.round(y - h / 2);
    const clipLeft = Math.max(0, -left);
    const clipTop = Math.max(0, -top);
    const clipWidth = Math.min(w - clipLeft, width - Math.max(0, left));
    const clipHeight = Math.min(h - clipTop, height - Math.max(0, top));
    if (clipWidth <= 0 || clipHeight <= 0) return null;
    const clipped = clipWidth === w && clipHeight === h ? input
      : await image(input).extract({ left: clipLeft, top: clipTop, width: clipWidth, height: clipHeight }).png().toBuffer();
    return { input: clipped, left: Math.max(0, left), top: Math.max(0, top) };
  }

  const backdrop = await loadImage(template.basePublicId, template.baseAssetUrl);
  const prepared = [];
  for (const layer of layers) {
    const x = width * layer.x / 100;
    const y = height * layer.y / 100;
    const w = Math.max(1, Math.round(width * layer.width / 100));
    if (layer.kind === 'text') {
      if (!layer.text?.trim()) continue;
      const text = escapeMarkup(layer.text.replace(/[\u0000-\u001f\u007f]/g, ' '));
      const size = Math.max(1, Math.round(width * layer.size / 100));
      const family = layer.font === 'Arial' ? 'sans' : 'serif';
      const style = `${layer.bold ? ' Bold' : ''}${layer.italic ? ' Italic' : ''}`;
      const color = /^#[a-f0-9]{6}$/i.test(layer.color) ? layer.color : '#ffffff';
      const rendered = await sharp({ text: {
        text: `<span foreground="${color}">${text}</span>`, font: `${family}${style} ${size}`, width: w, align: 'center', wrap: 'word-char', rgba: true,
      } }).png().toBuffer();
      const rotated = layer.rotation ? await image(rendered).rotate(layer.rotation, { background: '#00000000' }).png().toBuffer() : rendered;
      prepared.push({ still: await position(rotated, x, y) });
    } else {
      prepared.push({ asset: await loadImage(layer.publicId, layer.url), x, y, w, h: Math.max(1, Math.round(height * layer.height / 100)), rotation: layer.rotation || 0, frames: new Map() });
    }
  }

  const animatedAssets = [...media.values()].filter((asset) => asset.delays.length > 1);
  let frames = 1;
  let delay = 100;
  if (format === 'jpeg') {
    frames = 1;
  } else if (animatedAssets.length) {
    const duration = Math.min(10000, Math.max(motion ? ANIMATION_FRAMES * ANIMATION_DELAY_MS : 100, ...animatedAssets.map((asset) => asset.duration)));
    frames = Math.max(2, Math.min(60, Math.floor(maxPixels / (width * height)), Math.ceil(duration / 55)));
    delay = Math.max(20, Math.round(duration / frames));
  } else if (motion) {
    frames = Math.max(2, Math.min(ANIMATION_FRAMES, Math.floor(maxPixels / (width * height))));
    delay = ANIMATION_DELAY_MS;
  }
  const duration = frames * delay;
  const seed = template.basePublicId || template._id || 'card';

  const renderedFrames = [];
  for (let index = 0; index < frames; index += 1) {
    const time = index * delay;
    const base = await image(backdrop.input, { page: frameAt(backdrop, time) }).resize(width, height, { fit: 'cover' }).modulate({ brightness }).png().toBuffer();
    const overlays = [];
    if (motion) {
      overlays.push({ input: await sharp(Buffer.from(motionSvg(motion, { width, height, index, frames, seed, colors: motionColors }))).png().toBuffer(), left: 0, top: 0 });
    }
    for (const layer of prepared) {
      if (!layer.asset) {
        if (layer.still) overlays.push(layer.still);
        continue;
      }
      const page = frameAt(layer.asset, time % duration);
      if (!layer.frames.has(page)) {
        const fitted = await image(layer.asset.input, { page }).resize(layer.w, layer.h, { fit: 'inside' }).png().toBuffer();
        const rotated = layer.rotation ? await image(fitted).rotate(layer.rotation, { background: '#00000000' }).png().toBuffer() : fitted;
        layer.frames.set(page, await position(rotated, layer.x, layer.y));
      }
      if (layer.frames.get(page)) overlays.push(layer.frames.get(page));
    }
    renderedFrames.push(await image(base).composite(overlays).png().toBuffer());
  }

  if (format === 'jpeg') {
    const buffer = await image(renderedFrames[0]).flatten({ background: '#ffffff' }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    return { buffer, contentType: 'image/jpeg', extension: 'jpg', frames: 1 };
  }
  const gifOptions = { colours: 128, effort: 3, interFrameMaxError: 6, interPaletteMaxError: 3 };
  const buffer = frames === 1
    ? await image(renderedFrames[0]).gif(gifOptions).toBuffer()
    : await sharp(renderedFrames, { join: { animated: true } }).gif({ delay, loop: 0, ...gifOptions }).toBuffer();
  return { buffer, contentType: 'image/gif', extension: 'gif', frames };
}

async function renderFinishedCard(background, animation) {
  const { width, height } = await require('sharp')(background, { limitInputPixels: 1400000 }).metadata();
  return renderCard({ cardWidth: width, cardHeight: height, animation }, [], { format: 'gif', background, brightness: 1 });
}

module.exports = { renderCard, renderFinishedCard, motionSvg, ANIMATION_FRAMES };
