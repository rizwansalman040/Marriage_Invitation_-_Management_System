'use strict';

const env = require('../config/env');
const AppError = require('../utils/AppError');

/**
 * 404 for any route that did not match.
 *
 * @type {import('express').RequestHandler}
 */
function notFound(req, res, next) {
  next(new AppError('This feature is unavailable on the connected server.', 404, { code: 'ROUTE_NOT_FOUND' }));
}

/**
 * Central error handler. Turns every error into
 * { success: false, message, code?, errors? } with the right status.
 * In production, unexpected (500) errors return a generic message and NEVER a
 * stack trace; the details go to the server log only.
 *
 * @type {import('express').ErrorRequestHandler}
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  let status = 500;
  let message = 'Something went wrong on our side. Please try again.';
  let code;
  let details;

  if (err instanceof AppError) {
    status = err.statusCode;
    message = err.message;
    code = err.code;
    details = err.details;
  } else if (err.name === 'MulterError') {
    status = 400;
    code = 'UPLOAD_FAILED';
    message = err.code === 'LIMIT_FILE_SIZE' ? 'That image is too large. The maximum size is 5 MB.' : 'The file upload was not valid.';
  } else if (err.name === 'ValidationError' && err.errors) {
    status = 400;
    code = 'VALIDATION_FAILED';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = details[0] ? details[0].message : 'Validation failed.';
  } else if (err.name === 'CastError') {
    status = 400;
    code = 'BAD_ID';
    message = 'That identifier is not valid.';
  } else if (err.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    message = 'That value is already in use.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'BAD_JSON';
    message = 'The request body is not valid JSON.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    code = 'TOO_LARGE';
    message = 'The request body is too large.';
  }

  if (status >= 500) {
    // eslint-disable-next-line no-console
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    if (!env.isProd && !(err instanceof AppError)) message = err.message || message;
  }

  const body = { success: false, message };
  if (code) body.code = code;
  if (details) body.errors = details;
  if (!env.isProd && status >= 500) body.stack = err.stack;

  return res.status(status).json(body);
}

module.exports = { notFound, errorHandler };
