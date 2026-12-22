import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSystem } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import * as c from './contentTypes.controller.js';
import { keyParams, versionParams } from './contentTypes.validation.js';

/**
 * Definitions are code-defined and deployed (see definitions/), so there is deliberately no
 * create/edit-definition endpoint. Technical roles can only inspect versions and enable/disable.
 */
const manage = requireSystem('content-types.manage');
const r = Router();
r.use(authenticate);
r.get('/', c.list); // filtered to what the caller may see
r.get('/field-types', manage, c.fieldTypes);
r.get('/:key', validate({ params: keyParams }), c.get);
r.get('/:key/versions', manage, validate({ params: keyParams }), c.versions);
r.get('/:key/versions/:version', manage, validate({ params: versionParams }), c.version);
r.post('/:key/enable', manage, validate({ params: keyParams }), c.enable);
r.post('/:key/disable', manage, validate({ params: keyParams }), c.disable);
export default r;
