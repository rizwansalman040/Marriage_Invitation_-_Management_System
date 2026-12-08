'use strict';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

/**
 * Reads ?page and ?limit from the query string (limit is capped at 50).
 *
 * @param {{page?: string|number, limit?: string|number}} query
 * @returns {{page: number, limit: number, skip: number}}
 */
function parsePagination(query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(query.limit, 10) || DEFAULT_LIMIT));
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Builds the pagination block returned with every list.
 *
 * @param {number} total - Total matching documents.
 * @param {number} page
 * @param {number} limit
 * @returns {{page: number, limit: number, total: number, pages: number}}
 */
function pageMeta(total, page, limit) {
  return { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}

module.exports = { parsePagination, pageMeta, MAX_LIMIT };
