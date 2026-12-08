'use strict';

/**
 * Wraps an async route handler so a rejected promise reaches the central error
 * handler instead of crashing the request.
 *
 * @param {(req, res, next) => Promise<any>} fn - Async controller.
 * @returns {(req, res, next) => void} Express-compatible handler.
 */
module.exports = function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
