'use strict';

const r2 = require('./r2Storage');
const AppError = require('../utils/AppError');

const escapeMarkup = (text) => String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
const maxPixels = 25_000_000;

async function renderGif(template, layers, { load = r2.read } = {}) {
  const sharp = require('sharp');
  const width = template.cardWidth || 1000;
  const height = template.cardHeight || 1400;
  const image = (input, options = {}) => sharp(input, { limitInputPixels: maxPixels, ...options });
  const media = new Map();
  async function loadImage(key) {
    if (!r2.isR2Key(key)) throw new AppError('Replace the old storage artwork with an uploaded R2 image before generating this card.', 400, { code: 'CARD_BACKGROUND_REQUIRED' });
    if (!media.has(key)) {
      const input = await load(key);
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

  const backdrop = await loadImage(template.basePublicId);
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
      prepared.push({ asset: await loadImage(layer.publicId), x, y, w, h: Math.max(1, Math.round(height * layer.height / 100)), rotation: layer.rotation || 0, frames: new Map() });
    }
  }
  const animated = [...media.values()].filter((asset) => asset.delays.length > 1);
  const duration = Math.min(10000, Math.max(100, ...animated.map((asset) => asset.duration)));
  const frames = animated.length ? Math.max(2, Math.min(60, Math.floor(maxPixels / (width * height)), Math.ceil(duration / 55))) : 1;
  const delay = Math.max(20, Math.round(duration / frames));
  const renderedFrames = [];
  for (let index = 0; index < frames; index += 1) {
    const time = index * delay;
    const base = await image(backdrop.input, { page: frameAt(backdrop, time) }).resize(width, height, { fit: 'cover' }).modulate({ brightness: 0.8 }).png().toBuffer();
    const overlays = [];
    for (const layer of prepared) {
      if (!layer.asset) {
        if (layer.still) overlays.push(layer.still);
        continue;
      }
      const page = frameAt(layer.asset, time);
      if (!layer.frames.has(page)) {
        const fitted = await image(layer.asset.input, { page }).resize(layer.w, layer.h, { fit: 'inside' }).png().toBuffer();
        const rotated = layer.rotation ? await image(fitted).rotate(layer.rotation, { background: '#00000000' }).png().toBuffer() : fitted;
        layer.frames.set(page, await position(rotated, layer.x, layer.y));
      }
      if (layer.frames.get(page)) overlays.push(layer.frames.get(page));
    }
    renderedFrames.push(await image(base).composite(overlays).png().toBuffer());
  }
  return frames === 1 ? image(renderedFrames[0]).gif().toBuffer()
    : sharp(renderedFrames, { join: { animated: true } }).gif({ delay, loop: 0 }).toBuffer();
}

module.exports = { renderGif };
