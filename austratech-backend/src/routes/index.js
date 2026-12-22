import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from '../modules/auth/auth.routes.js';
import meRoutes from '../modules/users/me.routes.js';
import usersRoutes from '../modules/users/users.routes.js';
import rolesRoutes from '../modules/roles/roles.routes.js';
import auditRoutes from '../modules/audit/audit.routes.js';
import contentTypeRoutes from '../modules/content-types/contentTypes.routes.js';
import contentRoutes, { previewRouter } from '../modules/content-engine/content.routes.js';
import mediaRoutes from '../modules/media/media.routes.js';
import taxonomyRoutes from '../modules/taxonomy/taxonomy.routes.js';
import menuRoutes, { publicMenus } from '../modules/menus/menus.routes.js';
import settingsRoutes, { publicSettings } from '../modules/settings/settings.routes.js';
import redirectRoutes, { publicRedirects } from '../modules/seo/redirects.js';
import enquiryRoutes, { publicEnquiries } from '../modules/enquiries/enquiries.routes.js';
import commentRoutes, { publicComments } from '../modules/comments/comments.routes.js';
import publicRoutes from '../modules/public/public.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use(meRoutes); // GET/PATCH /me, GET /permissions
router.use('/admin/users', usersRoutes);
router.use('/admin/roles', rolesRoutes);
router.use('/admin/audit-logs', auditRoutes);
router.use('/admin/content-types', contentTypeRoutes);
router.use('/admin/content', contentRoutes);
router.use('/admin/media', mediaRoutes);
router.use('/admin/taxonomies', taxonomyRoutes);
router.use('/admin/menus', menuRoutes);
router.use('/admin/settings', settingsRoutes);
router.use('/admin/redirects', redirectRoutes);
router.use('/admin/enquiries', enquiryRoutes);
router.use('/admin/comments', commentRoutes);
router.use('/public/menus', publicMenus);
router.use('/public/settings', publicSettings);
router.use('/public/redirects', publicRedirects);
router.use('/public/enquiries', publicEnquiries);
router.use('/public/comments', publicComments);
router.use('/public', publicRoutes); // after the specific /public/* routers
router.use('/preview', previewRouter);

// Module routers are mounted here as each is built, e.g.:

export default router;
