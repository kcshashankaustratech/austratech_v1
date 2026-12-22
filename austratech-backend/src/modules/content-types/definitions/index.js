import page from './page.js';
import { validateRegistry } from '../define.js';
import blogPost from './blog-post.js';
import teamMember from './team-member.js';
import service from './service.js';
import project from './project.js';
import testimonial from './testimonial.js';
import partner from './partner.js';

/**
 * Every content type the CMS knows. To add one: create a file here (copy blog-post.js), list it below,
 * add its template to templates.registry.js, run `npm run types:sync -- --dry-run`, review, then deploy.
 * Pages use fixed fields; repeatable page sections can be added when the designs need them.
 */
export const contentTypeDefinitions = [page, blogPost, teamMember, service, project, testimonial, partner];

validateRegistry(contentTypeDefinitions); // fail at import time, not at runtime
