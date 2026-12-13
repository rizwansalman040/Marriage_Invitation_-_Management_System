'use strict';

const crypto = require('crypto');

/**
 * Builds a family link token: a readable name prefix plus 16 random hex characters (64 bits from the
 * system's secure random generator), e.g. "Mr King" -> "Mr_King_a7f29c8e41b05d93".
 *
 * The link is the only credential for the family's RSVP page, so the suffix is longer than a short
 * display code. Uniqueness is enforced by the database index, and the controller retries on a collision.
 *
 * @param {string} name - Family head's name.
 * @returns {string}
 */
function makeInviteToken(name) {
  const slug = String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/, '') || 'family';
  return `${slug}_${crypto.randomBytes(8).toString('hex')}`;
}

module.exports = { makeInviteToken };
