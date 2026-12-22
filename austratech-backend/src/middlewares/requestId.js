import { randomUUID } from 'node:crypto';

export function requestId(req, res, next) {
  const id = req.headers['x-request-id']?.toString().slice(0, 100) || randomUUID();
  req.id = id;
  res.setHeader('x-request-id', id);
  next();
}
