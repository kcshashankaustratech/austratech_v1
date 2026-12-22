import { EventEmitter } from 'node:events';

/**
 * In-process hooks fired AFTER a change is committed. Later steps subscribe instead of the engine
 * importing them:  Step 5 redirects -> 'slug.changed';  Step 6 cache/sitemap -> 'entry.published' etc.
 * Handlers must not throw into the request: listener errors are caught and logged by emit().
 */
export const EVENTS = Object.freeze({
  PUBLISHED: 'entry.published', // { type, entry, slug, previousSlug }
  UNPUBLISHED: 'entry.unpublished', // { type, entry, slug }
  DELETED: 'entry.deleted', // { type, id, slug, wasLive }
  SLUG_CHANGED: 'slug.changed', // { type, id, from, to }  (only for slugs that were public)
});

const bus = new EventEmitter();
bus.setMaxListeners(50);
export const contentEvents = bus;

export function emit(logger, event, payload) {
  for (const fn of bus.listeners(event)) {
    try {
      Promise.resolve(fn(payload)).catch((err) => logger.error({ err, event }, 'Content event handler failed'));
    } catch (err) {
      logger.error({ err, event }, 'Content event handler failed');
    }
  }
}
