import { ZodError } from 'zod';
import mongoose from 'mongoose';
import { AppError } from '../core/AppError.js';
import { logger } from '../core/logger.js';
import { config } from '../config/index.js';

/** Normalises every error type into the standard { error: {...} } response. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong';
  let details;

  if (err instanceof AppError) {
    ({ statusCode: status, code, message, details } = err);
  } else if (err instanceof ZodError) {
    status = 422; code = 'VALIDATION_ERROR'; message = 'Validation failed';
    details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 422; code = 'VALIDATION_ERROR'; message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400; code = 'BAD_REQUEST'; message = `Invalid value for ${err.path}`;
  } else if (err?.code === 11000) {
    status = 409; code = 'CONFLICT'; message = 'A record with these unique values already exists';
    details = Object.keys(err.keyPattern ?? {}).map((f) => ({ path: f, message: 'must be unique' }));
  } else if (err?.type === 'entity.parse.failed') {
    status = 400; code = 'BAD_REQUEST'; message = 'Malformed JSON body';
  } else if (err?.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request body too large';
  }

  const log = req.log ?? logger;
  if (status >= 500) log.error({ err }, 'Unhandled error');
  else log.warn({ code, status, msg: err.message }, 'Request failed');

  const body = { error: { code, message, requestId: req.id } };
  if (details) body.error.details = details;
  if (!config.isProd && status >= 500) body.error.stack = err.stack;
  res.status(status).json(body);
}
