import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../core/asyncHandler.js';
import { ok } from '../../core/response.js';
import { toPublicUser } from '../auth/auth.serializer.js';
import { User } from './user.model.js';

const r = Router();
r.get('/me', authenticate, (req, res) => ok(res, toPublicUser(req.user)));

r.patch(
  '/me',
  authenticate,
  validate({ body: z.object({ name: z.string().trim().min(2).max(120) }) }),
  asyncHandler(async (req, res) => {
    req.user.name = req.body.name;
    await User.updateOne({ _id: req.user._id }, { $set: { name: req.body.name } });
    ok(res, toPublicUser(req.user));
  }),
);

r.get('/permissions', authenticate, (req, res) => ok(res, req.access.toJSON()));
export default r;
