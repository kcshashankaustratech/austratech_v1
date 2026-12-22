import { AppError } from '../core/AppError.js';

/**
 * validate({ body, query, params }) with Zod schemas. Parsed (and stripped/coerced)
 * values replace the originals, so handlers only ever see validated input.
 */
export const validate = (schemas) => (req, _res, next) => {
  try {
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part]);
      if (!result.success) {
        const details = result.error.issues.map((i) => ({
          in: part,
          path: i.path.join('.'),
          message: i.message,
        }));
        return next(AppError.validation('Request validation failed', details));
      }
      // Express 5: req.query is a getter, so redefine it rather than assign
      Object.defineProperty(req, part, { value: result.data, writable: true, configurable: true, enumerable: true });
    }
    next();
  } catch (err) {
    next(err);
  }
};
