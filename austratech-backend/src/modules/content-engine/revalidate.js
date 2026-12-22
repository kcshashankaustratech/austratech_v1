import { config } from '../../config/index.js';
import { logger } from '../../core/logger.js';

/**
 * Tells the Next.js site which routes/tags to refresh after a publish, unpublish or delete.
 * Best effort and never throws: the content change has already been committed, and the public site
 * also revalidates on a timer, so a failed ping delays freshness but never loses data.
 */
export function revalidationTargets(definition, slugs = []) {
  const route = definition.presentation?.publicRoute;
  const tags = [`content:${definition.key}`, ...slugs.filter(Boolean).map((s) => `content:${definition.key}:${s}`)];
  // Public term counts (GET /public/taxonomies/:taxonomy) depend on which entries are live.
  if (definition.fields?.some((f) => f.type === 'taxonomy' && f.public)) tags.push('taxonomy');
  const paths = ['/']; // the home page shows featured/latest content from several types
  if (route) {
    paths.push(route);
    for (const s of slugs.filter(Boolean)) paths.push(`${route.replace(/\/$/, '')}/${s}`);
  }
  return { tags, paths: [...new Set(paths)] };
}

export const revalidate = (definition, slugs) => ping(revalidationTargets(definition, slugs), definition.key);

/** Approved comments on a post changed: also refreshes the post page and list (they show a count). */
export function refreshComments(definition, slug) {
  const { tags, paths } = revalidationTargets(definition, [slug]);
  return ping({ tags: ['comments', `comments:${slug}`, ...tags], paths }, 'comments');
}

/** For changes outside the content engine (menus, settings, terms, media). */
export const refreshSite = (tag) => ping({ tags: [tag], paths: ['/'] }, tag);

async function ping(body, label) {
  const { url, secret } = config.revalidate;
  if (!url) return { skipped: true };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(secret && { 'x-revalidate-secret': secret }) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) logger.warn({ status: res.status, type: label }, 'Revalidation request was rejected');
    return { ok: res.ok };
  } catch (err) {
    logger.warn({ err: err.message, type: label }, 'Revalidation request failed');
    return { ok: false };
  }
}
