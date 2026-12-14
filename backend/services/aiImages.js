'use strict';

/**
 * AI design generation behind the configured model slots.
 * Providers, model IDs, labels and API keys all come from environment settings (config/env.js).
 * Hosts only ever see the label, whether the model is available, and whether it takes a reference image.
 */

const env = require('../config/env');
const AppError = require('../utils/AppError');
const { detectImageType } = require('./uploadService');
const { PROVIDER_NAMES } = require('./imageProviders/common');

const providers = {
  cloudflare: require('./imageProviders/cloudflare'),
  openrouter: require('./imageProviders/openrouter'),
  openai: require('./imageProviders/openai'),
  gemini: require('./imageProviders/gemini'),
};

const MAX_REFERENCE_BYTES = 5 * 1024 * 1024;

// ---- one daily budget for every provider (resets at 00:00 UTC; per server instance) ----------------
const usage = { day: '', count: 0 };
const today = () => new Date().toISOString().slice(0, 10);

function reserveDailySlot() {
  if (usage.day !== today()) Object.assign(usage, { day: today(), count: 0 });
  if (usage.count >= env.AI_DAILY_LIMIT) {
    throw new AppError('The daily limit for AI designs has been reached. Please try again tomorrow or upload your own background.', 429, { code: 'AI_DAILY_LIMIT' });
  }
  usage.count += 1;
}
const refundDailySlot = () => { if (usage.count > 0) usage.count -= 1; };
const resetUsage = () => Object.assign(usage, { day: '', count: 0 });

// ---- model descriptions ---------------------------------------------------------------------------
const accountFor = (slot) => (slot.provider === 'cloudflare' ? env.CF_ACCOUNT_ID : '');
const isConfigured = (slot) => Boolean(env.AI_KEYS[slot.provider])
  && (slot.provider !== 'cloudflare' || /^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID || ''));

/** Whether a slot can take a reference image: true, false, or null when it cannot be checked. */
async function referenceSupport(slot, deps = {}) {
  if (slot.reference === 'true') return true;
  if (slot.reference === 'false') return false;
  const provider = providers[slot.provider];
  if (provider.referenceByDefault !== null) return provider.referenceByDefault;
  return provider.referenceSupport(slot.model, deps);
}

/**
 * The four slots as shown to hosts. No model IDs or keys are exposed.
 *
 * @returns {Promise<Array<{id: string, label: string, provider: string, available: boolean, supportsReference: boolean, note: string}>>}
 */
async function listModels(deps = {}) {
  return Promise.all(env.AI_MODELS.map(async (slot) => {
    const available = slot.enabled && isConfigured(slot);
    const support = available ? await referenceSupport(slot, deps) : false;
    let note = '';
    if (!slot.enabled) note = 'Turned off.';
    else if (!isConfigured(slot)) note = 'Not set up yet.';
    else if (support === null) note = 'Reference image support could not be confirmed.';
    else if (!support) note = 'Text description only (no reference image).';
    return { id: slot.id, label: slot.label, provider: PROVIDER_NAMES[slot.provider], available, supportsReference: support === true, note };
  }));
}

/**
 * Validates a reference upload (real JPEG or GIF bytes, max 5 MB) and converts it to a PNG still
 * (the first frame of a GIF) that every provider accepts.
 *
 * @param {Buffer} buffer
 * @returns {Promise<{buffer: Buffer, mime: string}>}
 */
async function prepareReference(buffer) {
  const type = detectImageType(buffer);
  if (!['jpg', 'gif'].includes(type)) throw new AppError('The reference image must be a JPG or a GIF.', 400, { code: 'BAD_REFERENCE' });
  if (buffer.length > MAX_REFERENCE_BYTES) throw new AppError('The reference image is larger than 5 MB.', 400, { code: 'BAD_REFERENCE' });
  try {
    const sharp = require('sharp');
    const png = await sharp(buffer, { pages: 1, limitInputPixels: 25_000_000 })
      .rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return { buffer: png, mime: 'image/png' };
  } catch {
    throw new AppError('The reference image could not be read. Try another JPG or GIF.', 400, { code: 'BAD_REFERENCE' });
  }
}

/** Complete cards include the pasted wording. Background-only requests reserve space for app text. */
function buildPrompt({ designPrompt, eventTitle, hasReference, completeCard }) {
  if (completeCard) return [
    'Create a finished, print-ready wedding invitation, edge to edge, with clear readable typography.',
    'Render the invitation wording exactly as supplied, including names, dates, times and venue. Preserve the language and spelling.',
    'Use scenery and style instructions as visual directions only. Print each supplied line once. Never add placeholders, sample names or missing details. Keep all lettering inside generous margins.',
    designPrompt.trim(),
  ].join('\n');
  const clean = (text, max) => String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const event = clean(eventTitle, 60).replace(/^wedding$/i, '');
  return [
    `Create the background artwork for a ${event ? `${event} ` : ''}wedding invitation card, in portrait orientation.`,
    `The host's design instructions: ${clean(designPrompt, 1000)}.`,
    hasReference ? 'Use the attached reference image as inspiration for colours, mood and decorative motifs, but do not copy any text from it.' : '',
    'Frame the scene along the edges. Keep the central area calm and dark from top to bottom for light wedding names, a personal dedication and venue details added later.',
    'Do not draw any text, letters, numbers, calligraphy, logos, watermarks or people.',
  ].filter(Boolean).join(' ').slice(0, 1900);
}

/**
 * Generates one design with the chosen slot and returns it as a JPEG cropped to the card shape.
 * A failure never switches to another provider: the host chooses what to try next.
 *
 * @param {{modelId: string, designPrompt: string, eventTitle?: string, referenceBuffer?: Buffer, allowTextOnly?: boolean, width?: number, height?: number}} input
 * @param {{fetchImpl?: Function}} [deps]
 * @returns {Promise<{buffer: Buffer, usedReference: boolean, model: {id: string, label: string}}>}
 */
async function generateDesign(input, deps = {}) {
  const slot = env.AI_MODELS.find((item) => item.id === input.modelId);
  if (!slot || !slot.enabled) throw new AppError('This model is not available.', 404, { code: 'AI_MODEL_UNAVAILABLE' });
  if (!isConfigured(slot)) throw new AppError(`${slot.label} is not set up yet. Choose another model.`, 503, { code: 'AI_NOT_CONFIGURED' });

  let reference = null;
  if (input.referenceBuffer) {
    const support = await referenceSupport(slot, deps);
    if (support === true) reference = await prepareReference(input.referenceBuffer);
    else if (!input.allowTextOnly) {
      throw new AppError(`${slot.label} cannot use a reference image. Choose another model, or continue with the text description only.`, 422, { code: 'REFERENCE_NOT_SUPPORTED' });
    }
  }

  const width = Math.min(2500, Math.max(500, Number(input.width) || 1000));
  const height = Math.min(2500, Math.max(600, Number(input.height) || 1400));
  reserveDailySlot();
  try {
    const raw = await providers[slot.provider].generate({
      model: slot.model, prompt: buildPrompt({ designPrompt: input.designPrompt, eventTitle: input.eventTitle, hasReference: Boolean(reference), completeCard: input.completeCard }),
      reference, width, height, key: env.AI_KEYS[slot.provider], accountId: accountFor(slot), timeoutMs: env.AI_TIMEOUT_MS, fetchImpl: deps.fetchImpl,
    });
    const sharp = require('sharp');
    let buffer;
    try {
      buffer = await sharp(raw, { limitInputPixels: 40_000_000 }).resize(width, height, { fit: input.completeCard ? 'inside' : 'cover', position: 'centre' }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      throw new AppError(`${PROVIDER_NAMES[slot.provider]} returned a file that is not a usable image. Please try again.`, 502, { code: 'AI_BAD_IMAGE' });
    }
    return { buffer, usedReference: Boolean(reference), model: { id: slot.id, label: slot.label } };
  } catch (error) {
    refundDailySlot();
    throw error;
  }
}

function generateCard(designPrompt, deps) {
  const slot = env.AI_MODELS.find((item) => item.enabled && isConfigured(item));
  if (!slot) throw new AppError('AI invitations are not configured yet.', 503, { code: 'AI_NOT_CONFIGURED' });
  return generateDesign({ modelId: slot.id, designPrompt, completeCard: true }, deps);
}

module.exports = { listModels, generateDesign, generateCard, buildPrompt, prepareReference, referenceSupport, resetUsage, providers };
