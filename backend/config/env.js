'use strict';

/**
 * Central, validated configuration.
 *
 * Every value the app needs comes from environment variables. This module reads
 * them once at startup, validates them, and exits with a clear message listing
 * EVERY problem if something is missing or malformed (fail fast, no half-booted
 * server). Nothing else in the codebase should read process.env directly.
 */

require('dotenv').config();

const problems = [];
const warnings = [];

/** Returns the trimmed raw value, or undefined when the variable is not set. */
function raw(name) {
  const value = process.env[name];
  return value === undefined ? undefined : String(value).trim();
}

/**
 * Reads a string variable.
 * @param {string} name - Environment variable name.
 * @param {{required?: boolean, defaultValue?: string, minLength?: number}} [opts]
 * @returns {string}
 */
function readString(name, { required = true, defaultValue, minLength = 1 } = {}) {
  const value = raw(name);
  if (value === undefined || value === '') {
    if (defaultValue !== undefined) return defaultValue;
    if (required) problems.push(`${name} is required but missing or empty.`);
    return '';
  }
  if (value.length < minLength) {
    problems.push(`${name} must be at least ${minLength} characters long.`);
  }
  return value;
}

/**
 * Reads an integer variable with optional bounds.
 * @param {string} name
 * @param {{defaultValue: number, min?: number, max?: number}} opts
 * @returns {number}
 */
function readInt(name, { defaultValue, min = -Infinity, max = Infinity }) {
  const value = raw(name);
  if (value === undefined || value === '') return defaultValue;
  if (!/^-?\d+$/.test(value)) {
    problems.push(`${name} must be a whole number (got "${value}").`);
    return defaultValue;
  }
  const parsed = Number.parseInt(value, 10);
  if (parsed < min || parsed > max) {
    problems.push(`${name} must be between ${min} and ${max} (got ${parsed}).`);
    return defaultValue;
  }
  return parsed;
}

/**
 * Reads a boolean variable (true/false, 1/0, yes/no).
 * @param {string} name
 * @param {boolean} [defaultValue=false]
 * @returns {boolean}
 */
function readBool(name, defaultValue = false) {
  const value = raw(name);
  if (value === undefined || value === '') return defaultValue;
  const normalized = value.toLowerCase();
  if (['true', '1', 'yes'].includes(normalized)) return true;
  if (['false', '0', 'no'].includes(normalized)) return false;
  problems.push(`${name} must be true or false (got "${value}").`);
  return defaultValue;
}

/**
 * Reads a comma-separated list of origins, trimming blanks and trailing slashes.
 * @param {string} name
 * @returns {string[]}
 */
function readOriginList(name) {
  const value = raw(name);
  if (!value) {
    problems.push(`${name} is required (comma-separated list of allowed frontend origins).`);
    return [];
  }
  const origins = value
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  origins.forEach((origin) => {
    try {
      const url = new URL(origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/') {
        problems.push(`${name} entry "${origin}" must be a bare origin such as https://app.example.com.`);
      }
    } catch (err) {
      problems.push(`${name} entry "${origin}" is not a valid URL.`);
    }
  });
  if (origins.length === 0) problems.push(`${name} must contain at least one origin.`);
  return origins;
}

/**
 * Reads an http(s) URL and strips trailing slashes.
 * @param {string} name
 * @returns {string}
 */
function readUrl(name) {
  const value = readString(name);
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad protocol');
    return value.replace(/\/+$/, '');
  } catch (err) {
    problems.push(`${name} must be a valid http(s) URL (got "${value}").`);
    return '';
  }
}

/**
 * Reads a duration like "30m", "12h" or "7d" and returns both the normalized
 * string (for jsonwebtoken) and milliseconds (for the cookie maxAge).
 * A unit is mandatory to avoid the "3600 seconds or milliseconds?" trap.
 * @param {string} name
 * @param {string} defaultValue
 * @returns {{text: string, ms: number}}
 */
function readDuration(name, defaultValue) {
  const value = raw(name) || defaultValue;
  const match = /^(\d+)\s*([smhd])$/i.exec(value);
  if (!match) {
    problems.push(`${name} must be a number followed by s, m, h or d, e.g. "7d" (got "${value}").`);
    return { text: defaultValue, ms: 7 * 24 * 60 * 60 * 1000 };
  }
  const unitMs = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
  const ms = Number(match[1]) * unitMs[match[2].toLowerCase()];
  if (ms <= 0) problems.push(`${name} must be greater than zero.`);
  return { text: `${match[1]}${match[2].toLowerCase()}`, ms };
}

// ---------------------------------------------------------------------------
// Read everything
// ---------------------------------------------------------------------------

const NODE_ENV = readString('NODE_ENV', { required: false, defaultValue: 'development' });
if (!['development', 'production', 'test'].includes(NODE_ENV)) {
  problems.push(`NODE_ENV must be development, production or test (got "${NODE_ENV}").`);
}
const isProd = NODE_ENV === 'production';

const PORT = readInt('PORT', { defaultValue: 5000, min: 1, max: 65535 });

const MONGO_URI = readString('MONGO_URI');
if (MONGO_URI && !/^mongodb(\+srv)?:\/\//.test(MONGO_URI)) {
  problems.push('MONGO_URI must start with mongodb:// or mongodb+srv://');
}

const JWT_SECRET = readString('JWT_SECRET', { minLength: 32 });
if (JWT_SECRET && /^replace-with/i.test(JWT_SECRET)) {
  problems.push('JWT_SECRET is still the example placeholder. Generate a real random secret.');
}
const jwtDuration = readDuration('JWT_EXPIRES_IN', '7d');

const CORS_ORIGINS = readOriginList('CORS_ORIGINS');
const COOKIE_DOMAIN = readString('COOKIE_DOMAIN', { required: false, defaultValue: '' });
if (COOKIE_DOMAIN && /^https?:\/\//i.test(COOKIE_DOMAIN)) {
  problems.push('COOKIE_DOMAIN must be a bare domain such as .yourdomain.com (no http://).');
}
const FRONTEND_PUBLIC_URL = readUrl('FRONTEND_PUBLIC_URL');

const ENABLE_BEARER_FALLBACK = readBool('ENABLE_BEARER_FALLBACK', false);
const BCRYPT_ROUNDS = readInt('BCRYPT_ROUNDS', { defaultValue: 10, min: 8, max: 14 });
const ALLOW_SEED = readBool('ALLOW_SEED', false);

/**
 * Reads a secret-like value pasted into a dashboard. Hosting dashboards keep wrapping quotes,
 * which silently break signatures, so they are removed here.
 */
function readSecret(name) {
  const value = (raw(name) || '').replace(/^(["'`])(.*)\1$/s, '$2').trim();
  return value;
}

// ---------------------------------------------------------------------------
// Cloudflare R2: the only media storage. Validated when first used (see
// services/r2Storage.js) so a typo never stops the API from booting.
// ---------------------------------------------------------------------------
const R2_ACCOUNT_ID = readSecret('R2_ACCOUNT_ID');
const R2_BUCKET = readSecret('R2_BUCKET');
const R2_ACCESS_KEY_ID = readSecret('R2_ACCESS_KEY_ID');
const R2_SECRET_ACCESS_KEY = readSecret('R2_SECRET_ACCESS_KEY');
const R2_PUBLIC_URL = readSecret('R2_PUBLIC_URL').replace(/\/+$/, '');
// Earlier public bases (e.g. an old pub-xxx.r2.dev link) that saved records may still use.
const R2_PUBLIC_URL_ALIASES = (raw('R2_PUBLIC_URL_ALIASES') || '').split(',')
  .map((item) => item.trim().replace(/\/+$/, '')).filter(Boolean);

// ---------------------------------------------------------------------------
// AI design generation: four configurable model slots shown in Template Studio.
// ---------------------------------------------------------------------------
const AI_PROVIDERS = ['cloudflare', 'openrouter', 'openai', 'gemini'];
const AI_SLOT_DEFAULTS = [
  { provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell' },
  { provider: 'openrouter', model: 'google/gemini-2.5-flash-image' },
  { provider: 'openai', model: 'gpt-image-1.5' },
  { provider: 'gemini', model: 'gemini-3.1-flash-image' },
];
const AI_MODELS = Object.freeze(AI_SLOT_DEFAULTS.map((defaults, index) => {
  const slot = index + 1;
  const provider = (raw(`MODEL_${slot}_PROVIDER`) || defaults.provider).toLowerCase();
  if (!AI_PROVIDERS.includes(provider)) {
    problems.push(`MODEL_${slot}_PROVIDER must be one of ${AI_PROVIDERS.join(', ')} (got "${provider}").`);
  }
  const reference = (raw(`MODEL_${slot}_REFERENCE`) || 'auto').toLowerCase();
  if (!['auto', 'true', 'false'].includes(reference)) {
    problems.push(`MODEL_${slot}_REFERENCE must be auto, true or false (got "${reference}").`);
  }
  return Object.freeze({
    slot,
    id: `model-${slot}`,
    provider,
    model: raw(`MODEL_${slot}_ID`) || defaults.model,
    label: raw(`MODEL_${slot}_LABEL`) || `Model ${slot}`,
    enabled: readBool(`MODEL_${slot}_ENABLED`, true),
    reference,
  });
}));
const AI_KEYS = Object.freeze({
  cloudflare: readSecret('CF_AI_API_TOKEN'),
  openrouter: readSecret('OPENROUTER_API_KEY'),
  openai: readSecret('OPENAI_API_KEY'),
  gemini: readSecret('GEMINI_API_KEY'),
});
const CF_ACCOUNT_ID = readSecret('CF_ACCOUNT_ID') || R2_ACCOUNT_ID;
// One shared budget for every provider, so switching models cannot bypass it.
const AI_DAILY_LIMIT = readInt('AI_DAILY_LIMIT', { defaultValue: 20, min: 1, max: 1000 });
const AI_HOST_HOURLY_LIMIT = readInt('AI_HOST_HOURLY_LIMIT', { defaultValue: 5, min: 1, max: 100 });
const AI_TIMEOUT_MS = readInt('AI_TIMEOUT_SECONDS', { defaultValue: 80, min: 10, max: 300 }) * 1000;

// ---------------------------------------------------------------------------
// Production sanity warnings (not fatal, but worth seeing in the logs)
// ---------------------------------------------------------------------------

if (isProd) {
  if (FRONTEND_PUBLIC_URL && !FRONTEND_PUBLIC_URL.startsWith('https://')) {
    warnings.push('FRONTEND_PUBLIC_URL is not https. Secure cookies and WhatsApp previews expect https in production.');
  }
  if (CORS_ORIGINS.some((origin) => /localhost|127\.0\.0\.1/.test(origin))) {
    warnings.push('CORS_ORIGINS still contains a localhost origin. Remove it for production.');
  }
  if (!COOKIE_DOMAIN && !ENABLE_BEARER_FALLBACK) {
    warnings.push(
      'COOKIE_DOMAIN is empty and ENABLE_BEARER_FALLBACK=false. If the frontend and API are on different sites, ' +
        'use subdomains of one domain with COOKIE_DOMAIN=.yourdomain.com.'
    );
  }
  if (ALLOW_SEED) {
    warnings.push('ALLOW_SEED=true in production. Set it back to false after running the seeder once.');
  }
}

if (problems.length > 0) {
  const lines = problems.map((p, i) => `  ${i + 1}. ${p}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(
    `\nConfiguration error: the server cannot start.\n${lines}\n\n` +
      'Fix the values in your .env file (see .env.example for a documented template).\n'
  );
  process.exit(1);
}

if (NODE_ENV !== 'test') {
  warnings.forEach((w) => {
    // eslint-disable-next-line no-console
    console.warn(`[config warning] ${w}`);
  });
}

module.exports = Object.freeze({
  NODE_ENV,
  isProd,
  isDev: NODE_ENV === 'development',
  isTest: NODE_ENV === 'test',
  PORT,
  MONGO_URI,
  JWT_SECRET,
  JWT_EXPIRES_IN: jwtDuration.text,
  JWT_EXPIRES_MS: jwtDuration.ms,
  CORS_ORIGINS: Object.freeze(CORS_ORIGINS),
  COOKIE_DOMAIN,
  FRONTEND_PUBLIC_URL,
  ENABLE_BEARER_FALLBACK,
  BCRYPT_ROUNDS,
  ALLOW_SEED,
  R2_ACCOUNT_ID,
  R2_BUCKET,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_PUBLIC_URL,
  R2_PUBLIC_URL_ALIASES: Object.freeze(R2_PUBLIC_URL_ALIASES),
  AI_MODELS,
  AI_KEYS,
  CF_ACCOUNT_ID,
  AI_DAILY_LIMIT,
  AI_HOST_HOURLY_LIMIT,
  AI_TIMEOUT_MS,
});
