import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSuperAdmin, requireSystem } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import { idParams } from '../../utils/schemas.js';
import * as c from './users.controller.js';
import * as v from './users.validation.js';

const r = Router();
r.use(authenticate, requireSystem('users.manage'));
r.get('/', validate({ query: v.listQuery }), c.list);
r.post('/', requireSuperAdmin, validate({ body: v.createUserBody }), c.create);
r.get('/:id', validate({ params: idParams }), c.get);
r.patch('/:id', validate({ params: idParams, body: v.updateUserBody }), c.update);
r.post('/:id/set-password', requireSuperAdmin, validate({ params: idParams, body: v.setPasswordBody }), c.setPassword);
r.post('/:id/deactivate', validate({ params: idParams }), c.deactivate);
r.post('/:id/reactivate', validate({ params: idParams }), c.reactivate);
r.post('/:id/reset-mfa', validate({ params: idParams }), c.resetMfa);
export default r;
