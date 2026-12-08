import { env } from '../config/env';

const KEY = 'wis_bearer_token';

/** Reads the fallback token (only used when VITE_USE_BEARER_FALLBACK=true). */
export function getStoredToken() {
  if (!env.USE_BEARER_FALLBACK) return null;
  try {
    return window.localStorage.getItem(KEY);
  } catch (err) {
    return null;
  }
}

/** Saves the fallback token returned by login/register. No-op in cookie mode. */
export function storeToken(token) {
  if (!env.USE_BEARER_FALLBACK || !token) return;
  try {
    window.localStorage.setItem(KEY, token);
  } catch (err) {
    // storage blocked: the session just won't survive a reload
  }
}

/** Removes the fallback token. */
export function clearStoredToken() {
  try {
    window.localStorage.removeItem(KEY);
  } catch (err) {
    // ignore
  }
}
