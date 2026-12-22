# Content engine (developer guide)

## Data model
`content_entries` — one document per entry, any type.

| Field | Meaning |
|---|---|
| `type`, `typeVersion` | Content type key and the definition version the data was last validated against |
| `slug` | Working slug (unique per type; also unique against other entries' live slugs) |
| `status` | Workflow state of the **working copy**: draft, in_review, approved, published, archived |
| `data` | Validated field values (the shape comes from the definition) |
| `version` | Working revision number; the optimistic-lock token clients must send back |
| `live` | Last published snapshot `{ slug, data, version, publishedAt, ... }`, or `null`. **The only thing public endpoints may read** |
| `refIds`, `liveRefIds` | Ids of every entry/term/media asset referenced by the working / live copy |
| `slugHistory` | Slugs that were public and later changed (Step 5 turns these into 301 redirects) |

`content_entry_versions` — append-only. One row per saved change: create, update, restore, duplicate.
Rows survive deletion of their entry (history and attribution are kept).

## Request lifecycle
`authenticate` -> `requireContentAction(action)` -> `resolveContentType` -> `validate` -> controller -> service.
The route guard checks the *type-level* permission; the service checks what depends on the entry
(ownership for Authors, state, slug rights, references).

## Concurrency
`PATCH` and the review actions take `version`. A stale version returns `409`. Writes use
`updateOne({ _id, version })`, so two simultaneous saves cannot both win. Publish, restore, create and update
run in a MongoDB transaction (replica set required); audit, events and revalidation run after commit.

## Validation modes
- save / duplicate / restore: `draft` (formats enforced, `required` not)
- submit / approve / publish: `publish` (everything enforced)
Unknown keys in a request are rejected. Stored data from an older type version is read with unknown keys
stripped, and the entry moves to the current `typeVersion` on its next save.

## References
`verifyReferences` runs on every write. Entry references must exist, be of the declared type, not point at the
entry itself, and (for publish) be live. Terms and media are looked up in `taxonomy_terms` / `media_assets`.
**Step 5 contract:** media documents need `kind` (`image` | `file`), `width`, `height`; terms need `taxonomy`.
To use different storage, call `registerChecker('media' | 'term', fn)` from `references.js`.
Before deleting an asset, Step 5 must check `ContentEntry.exists({ $or: [{ refIds: id }, { liveRefIds: id }] })`.

## Hooks
Subscribe in later steps rather than editing the engine:
```js
import { contentEvents, EVENTS } from '../content-engine/events.js';
contentEvents.on(EVENTS.SLUG_CHANGED, ({ type, id, from, to }) => createRedirect(...));
```

## Adding a content type
No engine changes. Add the definition (see `content-types.md`), run `npm run types:sync` (this also creates the
per-type indexes), grant roles access. The admin form is rendered from `GET /admin/content-types/:key`.

## Known limits (deliberate)
- List search is a case-insensitive substring match on `searchText` (not index-assisted). Fine for a marketing
  site; move to Atlas Search or a text index if a type grows past tens of thousands of entries.
- Unpublishing or deleting an entry that other *live* entries reference is allowed for unpublish (the public API
  in Step 6 must drop dangling references) and blocked for delete.
- Scheduled publishing is deferred (requirements addendum); `status: scheduled` is intentionally absent.

## Publish date (round 2)
`publish` accepts an optional `publishedAt` so migrated content keeps its original date:
- ISO datetime (with offset) or plain date (UTC midnight); dates in the future are refused (scheduling is deferred), as are dates before 2000.
- It sets `entry.publishedAt` (used for sorting and the public list) and `live.publishedAt` (public `updatedAt` and the sitemap `lastmod`). Without it, the first publication date is kept and the live snapshot is stamped with the time of publishing, as before.
- `POST /:type/:id/published-at` `{ publishedAt, version?, note? }` corrects the date of an entry that is already live without touching the working copy or its version. Both routes need the `publish` permission on the type.
- Revisions record content changes only, so date changes are written to the audit log (`content.published` carries `publishedAt`; `content.publish-date.changed` carries `from`, `to` and `note`).
