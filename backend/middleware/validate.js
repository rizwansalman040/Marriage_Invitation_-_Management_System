'use strict';

const { validationResult } = require('express-validator');
const AppError = require('../utils/AppError');

/**
 * Ends a chain of express-validator rules: if any rule failed, responds 400
 * with a per-field list (first error per field only).
 *
 * @type {import('express').RequestHandler}
 */
function handleValidation(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = result.array({ onlyFirstError: true }).map((e) => ({ field: e.path, message: e.msg }));
  return next(new AppError(details[0].message || 'Validation failed.', 400, { code: 'VALIDATION_FAILED', details }));
}

/**
 * Builds a middleware array: the given rule chains followed by the result check.
 * Usage: router.post('/x', validate(rules), controller)
 *
 * @param {...(object|object[])} rules - express-validator chains (or arrays of them).
 * @returns {Array<import('express').RequestHandler>}
 */
function validate(...rules) {
  return [...rules.flat(), handleValidation];
}

module.exports = { validate };
