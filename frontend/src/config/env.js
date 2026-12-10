/**
 * The ONLY place that reads import.meta.env. Everything environment-specific
 * (API URL, app name, switches) comes from the .env file / host dashboard, so
 * going live never needs a code change, only a rebuild with new values.
 */

const raw = import.meta.env;
const errors = [];

const apiBase = raw.DEV && raw.MODE === 'local-api' ? `${window.location.origin}/api`
  : String(raw.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
if (!apiBase) {
  errors.push('VITE_API_BASE_URL is missing. Example: http://localhost:5000/api');
} else {
  try {
    const url = new URL(apiBase);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol');
  } catch (err) {
    errors.push(`VITE_API_BASE_URL is not a valid URL: "${apiBase}"`);
  }
}

const isTrue = (value) => String(value || '').trim().toLowerCase() === 'true';

export const env = Object.freeze({
  API_BASE_URL: apiBase,
  APP_NAME: String(raw.VITE_APP_NAME || 'Wedding Invitations').trim(),
  ENABLE_DEV_LOGIN: isTrue(raw.VITE_ENABLE_DEV_LOGIN),
  USE_BEARER_FALLBACK: isTrue(raw.VITE_USE_BEARER_FALLBACK),
  IS_PROD: Boolean(raw.PROD),
  CONFIG_ERRORS: Object.freeze(errors),
});

if (env.IS_PROD && env.ENABLE_DEV_LOGIN) {
  // eslint-disable-next-line no-console
  console.warn('VITE_ENABLE_DEV_LOGIN is true in a production build. Set it to false.');
}
