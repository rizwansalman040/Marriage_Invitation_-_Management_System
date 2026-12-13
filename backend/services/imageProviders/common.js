'use strict';

const AppError = require('../../utils/AppError');

const KEY_NAMES = Object.freeze({ cloudflare: 'CF_AI_API_TOKEN', openrouter: 'OPENROUTER_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY' });
const PROVIDER_NAMES = Object.freeze({ cloudflare: 'Cloudflare', openrouter: 'OpenRouter', openai: 'OpenAI', gemini: 'Gemini' });
const RATIOS = Object.freeze([['1:1', 1], ['2:3', 2 / 3], ['3:4', 3 / 4], ['4:5', 4 / 5], ['9:16', 9 / 16], ['3:2', 3 / 2], ['4:3', 4 / 3], ['5:4', 5 / 4], ['16:9', 16 / 9]]);

/** The supported aspect ratio closest to the card's shape, e.g. 1000x1400 -> "3:4". */
function closestRatio(width, height) {
  const target = width / height;
  return RATIOS.reduce((best, item) => (Math.abs(item[1] - target) < Math.abs(best[1] - target) ? item : best))[0];
}

/**
 * Turns a provider failure into a safe, actionable error. Only the status and a short error code are
 * logged; the response body is never forwarded to the browser.
 */
function providerError(provider, status, detail = '') {
  const name = PROVIDER_NAMES[provider] || provider;
  // eslint-disable-next-line no-console
  console.error(`[ai] ${provider} failed:`, status, String(detail).replace(/[\r\n]+/g, ' ').slice(0, 160));
  if (status === 401 || status === 403) return new AppError(`${name} rejected the API key. Ask the administrator to check ${KEY_NAMES[provider]}.`, 502, { code: 'AI_KEY_REJECTED' });
  if (status === 402) return new AppError(`${name} reports that the account has no credit left. Try another model.`, 502, { code: 'AI_NO_CREDIT' });
  if (status === 429) return new AppError(`${name} is limiting requests or its quota is used up. Wait a few minutes or try another model.`, 429, { code: 'AI_PROVIDER_LIMIT' });
  if (status === 404) return new AppError(`${name} does not recognise this model. Ask the administrator to check the model ID.`, 502, { code: 'AI_MODEL_NOT_FOUND' });
  if (status === 400 || status === 422) return new AppError(`${name} could not use this request. Try a simpler description, or remove the reference image.`, 422, { code: 'AI_REQUEST_REJECTED' });
  return new AppError(`${name} could not create a design right now. Try again, or choose another model.`, 502, { code: 'AI_FAILED' });
}

/**
 * Sends a request and returns the parsed JSON, or throws a safe error.
 *
 * @param {string} provider
 * @param {string} url
 * @param {{headers: object, body: string|FormData, timeoutMs: number, fetchImpl?: Function}} request
 */
async function send(provider, url, { headers, body, timeoutMs, fetchImpl = fetch }) {
  let response;
  try {
    response = await fetchImpl(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (['TimeoutError', 'AbortError'].includes(error?.name)) {
      throw new AppError(`${PROVIDER_NAMES[provider]} took too long to answer. Please try again.`, 504, { code: 'AI_TIMEOUT' });
    }
    // eslint-disable-next-line no-console
    console.error(`[ai] ${provider} unreachable:`, error?.code || error?.name);
    throw new AppError(`${PROVIDER_NAMES[provider]} could not be reached. Please try again.`, 502, { code: 'AI_UNREACHABLE' });
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const apiError = json?.error;
    throw providerError(provider, response.status, [apiError?.code, apiError?.type, apiError?.status, apiError?.message].filter((item) => typeof item === 'string').join(' | '));
  }
  return json;
}

const dataUrlToBuffer = (value) => {
  const match = /^data:image\/[a-z+.-]+;base64,([a-z\d+/=\s]+)$/i.exec(String(value || ''));
  return match ? Buffer.from(match[1], 'base64') : null;
};

const noImage = (provider) => providerError(provider, 200, 'no image in the response');

module.exports = { KEY_NAMES, PROVIDER_NAMES, closestRatio, providerError, send, dataUrlToBuffer, noImage };
