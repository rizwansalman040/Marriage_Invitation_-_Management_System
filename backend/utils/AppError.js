'use strict';

/**
 * An error the API deliberately raises (bad input, no permission, not found...).
 * The central error handler turns it into a clean JSON response.
 */
class AppError extends Error {
  /**
   * @param {string} message - Safe, human-readable message shown to the client.
   * @param {number} [statusCode=500] - HTTP status code.
   * @param {{code?: string, details?: Array<{field: string, message: string}>}} [extra]
   *   code: machine-readable code the frontend can branch on (e.g. ACCOUNT_PENDING);
   *   details: per-field validation messages.
   */
  constructor(message, statusCode = 500, { code, details } = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;
