'use strict';

const crypto = require('crypto');

/**
 * Builds a readable invite token from the family head's name, e.g.
 * "Mr Sheru" -> "Mr_Sheru-3fa91c2d7b40". The random suffix keeps the link
*
 * @param {string} name
 * @returns {string}
 */
function makeInviteToken(name) {
  const slug = String(name || '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/, '') || 'family';
  return `${slug}-${crypto.randomBytes(6).toString('hex')}`;
}

module.exports = { makeInviteToken };
