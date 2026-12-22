import { AppError } from '../core/AppError.js';

export const notFound = (req, _res, next) =>
  next(AppError.notFound(`Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
