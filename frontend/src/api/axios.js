import axios from 'axios';
import { env } from '../config/env';
import { getStoredToken, clearStoredToken } from './tokenStorage';

/**
 * Turns any axios error into a plain object the UI can show.
 * @param {*} error - Error thrown by axios (or anything else).
 * @returns {{message: string, status: number, code: string, fieldErrors: Object<string,string>}}
 */
export function normalizeError(error) {
  if (error && error.normalized) return error.normalized;

  const response = error && error.response;
  if (!response) {
    const timedOut = ['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code);
    return {
      message: timedOut
        ? 'The server took too long to answer. Please try again.'
        : axios.isAxiosError(error) ? 'Cannot reach the server. Check your connection and try again.'
          : 'The action couldn’t finish. Please try again.',
      status: 0,
      code: 'NETWORK',
      fieldErrors: {},
    };
  }

  const data = response.data && typeof response.data === 'object' && !(response.data instanceof Blob) ? response.data : {};
  const missingRoute = data.code === 'ROUTE_NOT_FOUND' || /^Route not found:/i.test(data.message || '');
  const fieldErrors = {};
  (Array.isArray(data.errors) ? data.errors : []).forEach((item) => {
    if (item && item.field && !fieldErrors[item.field]) fieldErrors[item.field] = item.message;
  });

  return {
    message: missingRoute ? 'This feature is unavailable on the connected server. Please try again after the server is updated.'
      : typeof data.message === 'string' && data.message ? data.message
        : response.status === 404 ? 'The requested item couldn’t be found.'
          : response.status >= 500 ? 'The server couldn’t complete the request. Try again shortly.'
            : 'The request couldn’t be completed. Please try again.',
    status: response.status,
    code: data.code || '',
    fieldErrors,
  };
}

/** Shortcut: the user-facing message of any error. */
export const getErrorMessage = (error) => normalizeError(error).message;

export const api = axios.create({
  baseURL: env.API_BASE_URL || undefined,
  withCredentials: true, // send the HTTP-only session cookie
  timeout: 20000,
  headers: { Accept: 'application/json' },
});

let onSessionEnded = null;

/**
 * Registers a callback run when the server says the session is over (expired
 * token, blocked or pending account) on a normal request.
 * @param {(error: object) => void} handler
 * @returns {() => void} Unsubscribe function.
 */
export function setSessionEndedHandler(handler) {
  onSessionEnded = handler;
  return () => {
    if (onSessionEnded === handler) onSessionEnded = null;
  };
}

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Calls where a 401 is a normal answer, not a "session ended" event.
const QUIET_PATHS = ['/auth/login', '/auth/register', '/auth/me', '/auth/logout'];

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const body = error.response?.data;
    if (body instanceof Blob && body.type.includes('json')) {
      try {
        error.response.data = JSON.parse(await body.text());
      } catch {
        // Fall back to the HTTP status when the response cannot be decoded.
      }
    }
    const normalized = normalizeError(error);
    error.normalized = normalized;

    const url = (error.config && error.config.url) || '';
    const quiet = QUIET_PATHS.some((path) => url.startsWith(path));
    const sessionEnded =
      normalized.status === 401 || ['ACCOUNT_BLOCKED', 'ACCOUNT_PENDING'].includes(normalized.code);

    if (sessionEnded && !quiet) {
      clearStoredToken();
      if (onSessionEnded) onSessionEnded(normalized);
    }
    return Promise.reject(error);
  }
);
