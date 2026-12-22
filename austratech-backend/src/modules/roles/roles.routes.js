import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSystem } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import { idParams } from '../../utils/schemas.js';
import * as c from './roles.controller.js';
import * as v from './roles.validation.js';

const r = Router();
r.use(authenticate, requireSystem('roles.manage'));
r.get('/', c.list);
r.post('/', validate({ body: v.createRoleBody }), c.create);
r.get('/:id', validate({ params: idParams }), c.get);
r.patch('/:id', validate({ params: idParams, body: v.updateRoleBody }), c.update);
r.delete('/:id', validate({ params: idParams }), c.remove);
export default r;
