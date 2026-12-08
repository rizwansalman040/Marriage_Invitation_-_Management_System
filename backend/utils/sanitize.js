'use strict';

/**
 * Cleans free text from users: removes control characters and angle brackets
 * (so nothing HTML-like is ever stored) and collapses whitespace.
 *
 * @param {*} value - Raw input.
 * @returns {string} Cleaned, trimmed string.
 */
function cleanText(value) {
  return String(value === undefined || value === null ? '' : value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escapes a string for safe use inside a RegExp (used for search boxes).
 *
 * @param {string} value
 * @returns {string}
 */
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { cleanText, escapeRegex };
