'use strict';

/**
 * Free AI wedding backgrounds using Cloudflare Workers AI (FLUX.1 schnell).
 *
 * The result is returned to the browser as a preview only. Nothing is stored
 * until the host clicks "Use this design" and saves the template, which then
 * follows the normal upload path (R2/Cloudinary + media library).
 */

const sharp = require('sharp');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const MODEL = '@cf/black-forest-labs/flux-1-schnell';
const STYLES = {
  royal: 'deep maroon and antique gold, ornate Mughal-inspired gold border, luxurious',
  floral: 'ivory paper, soft watercolor roses and a delicate gold floral frame',
  emerald: 'rich emerald green and gold, elegant arabesque patterns',
  pastel: 'soft blush pink and sage green pastel flowers, romantic and gentle',
  minimal: 'clean modern minimal off-white paper texture, thin gold line frame',
  night: 'midnight navy with warm gold fairy lights and small gold stars, festive',
};
const STYLE_KEYS = Object.keys(STYLES);

// Free plan resets daily at 00:00 UTC. In-memory: resets on restart and is per server instance.
const usage = { day: '', count: 0 };
const today = () => new Date().toISOString().slice(0, 10);

function reserveDailySlot() {
  if (usage.day !== today()) Object.assign(usage, { day: today(), count: 0 });
  if (usage.count >= env.AI_DAILY_LIMIT) {
    throw new AppError('The free AI design limit for today has been reached. Please try again tomorrow or upload your own background.', 429, { code: 'AI_DAILY_LIMIT' });
  }
  usage.count += 1;
}
const refundDailySlot = () => { if (usage.count > 0) usage.count -= 1; };

const clean = (text, max) => String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Builds the model prompt. The card text is added later by the renderer, so the art must contain none. */
function buildPrompt({ style, eventTitle, notes }) {
  const event = clean(eventTitle, 40).replace(/[^\p{L}\p{N} '&-]/gu, '');
  const extra = clean(notes, 200);
  return [
    `Elegant ${event ? `${event} ` : ''}wedding invitation card background,`,
    `${STYLES[style] || STYLES.royal},`,
    'vertical portrait composition, decorative artwork mostly along the top and bottom edges,',
    'large calm empty space in the centre for text,',
    extra ? `${extra},` : '',
    'no text, no letters, no numbers, no calligraphy, no logo, no watermark, no people',
  ].join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
}

function accountId() {
  if (env.R2_ACCOUNT_ID) return env.R2_ACCOUNT_ID;
  return /^[a-f0-9]{32}$/i.test(env.CLOUDINARY_CLOUD_NAME || '') ? env.CLOUDINARY_CLOUD_NAME : '';
}

/**
 * Generates one background and crops it to the card's shape.
 *
 * @param {{style: string, eventTitle?: string, notes?: string, width?: number, height?: number}} input
 * @param {{fetchImpl?: typeof fetch}} [deps]
 * @returns {Promise<Buffer>} JPEG bytes.
 */
async function generateBackground(input, { fetchImpl = fetch } = {}) {
  const account = accountId();
  if (!env.AI_API_TOKEN || !account) {
    throw new AppError('AI designs are not set up yet. Add CF_AI_API_TOKEN (and the Cloudflare account id) to the backend settings.', 503, { code: 'AI_NOT_CONFIGURED' });
  }
  reserveDailySlot();
  try {
    let response;
    try {
      response = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODEL}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.AI_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: buildPrompt(input), steps: 6, seed: Math.floor(Math.random() * 1e9) }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      throw new AppError('The AI service did not respond in time. Please try again.', 504, { code: 'AI_TIMEOUT' });
    }
    const body = await response.json().catch(() => null);
    const apiCode = body?.errors?.[0]?.code;
    if (response.status === 401 || response.status === 403) {
      throw new AppError('The AI token was rejected. Create a Cloudflare API token with Workers AI permission and set CF_AI_API_TOKEN.', 502, { code: 'AI_TOKEN_REJECTED' });
    }
    if (response.status === 429 || apiCode === 4006) {
      throw new AppError('The free AI allowance for today is used up. Please try again tomorrow or upload your own background.', 429, { code: 'AI_DAILY_LIMIT' });
    }
    const encoded = body?.result?.image || body?.image;
    if (!response.ok || !encoded) {
      console.error('[ai] Workers AI failed:', response.status, JSON.stringify(body?.errors || body?.messages || 'no error details').slice(0, 500));
      throw new AppError('The AI could not create a design right now. Please try again.', 502, { code: 'AI_FAILED' });
    }
    const width = Math.min(2500, Math.max(500, Number(input.width) || 1000));
    const height = Math.min(2500, Math.max(600, Number(input.height) || 1400));
    return await sharp(Buffer.from(encoded, 'base64'), { limitInputPixels: 25_000_000 })
      .resize(width, height, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch (error) {
    refundDailySlot();
    throw error;
  }
}

module.exports = { generateBackground, buildPrompt, STYLE_KEYS, STYLES };
