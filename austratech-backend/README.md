# Austratech CMS API

Node.js (ES modules) + Express + MongoDB (Mongoose) + Zod. Backend for the Austratech website and extensible CMS.

## Quick start
```bash
docker compose up -d          # MongoDB single-node replica set (needed for transactions)
cp .env.example .env          # then set real secrets (min 32 chars)
npm install
npm run seed                  # system roles, content types + first Super Admin (set SEED_ADMIN_EMAIL)
npm run types:sync            # deploy step: sync code-defined content types (-- --dry-run to preview)
npm run dev                   # http://localhost:4000/api/v1/health/live
npm test                      # unit tests; add TEST_MONGODB_URI=... (disposable DB) for integration tests
```

## Structure
```
src/
  server.js            Boot: connect DB, listen, graceful shutdown
  app.js               Express app factory (security, parsing, logging, routes, errors)
  config/              env.js (Zod-validated env), index.js (typed config object)
  core/                logger, AppError, asyncHandler, response helpers
  db/                  Mongo connection
  middlewares/         requestId, rateLimiter, validate, notFound, errorHandler
                       (authenticate / authorize / preview added in Step 2-4)
  routes/              v1 router + health routes; mounts every module router
  modules/             One folder per domain (see below)
  jobs/                Background jobs (scheduling deferred to a later phase)
  utils/               Small shared helpers
migrations/            migrate-mongo scripts (indexes, schema-version upgrades)
scripts/               seed.js etc.
openapi/               OpenAPI spec
tests/                 node:test suites
docs/                  Design notes
```

## Module convention (src/modules/<name>/)
`<name>.model.js` · `<name>.validation.js` (Zod) · `<name>.service.js` (business rules, no req/res)
· `<name>.controller.js` (thin HTTP layer) · `<name>.routes.js`

| Module | Responsibility | Build step |
|---|---|---|
| auth | login, refresh, logout, reset, MFA, tokens | 2 |
| users, roles | accounts, RBAC by content type + action | 2 |
| audit | security + content activity log | 2 |
| content-types | registry, field definitions, versions (done) | 3 |
| content-engine | generic entries, revisions, workflow, preview (done) | 4 |
| media, taxonomy, menus, settings | supporting modules | 5 |
| seo | redirects, sitemap, robots | 5 |
| enquiries | public form, admin triage, retention | 5 |
| comments | blog comments and moderation | round 2 |
| public | read-only published API, revalidation | 6 |

## Auth model (Step 2)
- **Login:** password (argon2id) -> for Super Admin/Admin (roles with `mfaRequired`) a TOTP step; first login forces MFA enrolment. 8 single-use recovery codes are shown once and stored hashed. TOTP secrets are AES-256-GCM encrypted at rest; used TOTP steps cannot be replayed.
- **Tokens:** 15-min access JWT (Bearer). Refresh token is an httpOnly cookie scoped to `/api/v1/auth`, rotated on every use; presenting an already-used token revokes the whole session family. Cookie endpoints also check the `Origin` header.
- **Every request** reloads the user and roles from the database, so deactivation, role changes and password resets take effect immediately.
- **Lockout:** 5 failed attempts -> 15 min lock. Errors are generic, so account existence and lock state are not revealed.
- **Accounts:** there is no self-registration. Only a Super Admin can create users (`POST /admin/users` with `password`), set another user's password (`POST /admin/users/:id/set-password`) or change roles.
- **RBAC:** `requireSystem('users.manage')` for system areas; `requireContentAction('publish')` for content (uses `:type`, sets `req.contentAccess.ownOnly` for the Author role, enforced by the content engine in Step 4).
- **Audit:** append-only `audit_logs` (model blocks updates/deletes). Passwords and tokens are never logged.
- **Email:** `src/utils/mailer.js` logs in development; wire a real provider before production (forgot-password reset links depend on it).

## Content-type registry (Step 3)
- **Code-defined, DB-synced:** types live in `src/modules/content-types/definitions/` and are synced to `content_types` at deploy (`npm run types:sync`). There is deliberately no API to edit definitions.
- **Versioned:** each definition change creates the next version and an append-only snapshot. Breaking changes need `--allow-breaking` plus a data migration. Removed types are retired, never deleted.
- **Runtime validator:** `compileEntryValidator(definition, { mode: 'draft' | 'publish' })` is built from the definition. The content engine (Step 4) uses it for every write.
- **Public exposure:** a field is public only with `public: true`; a type is public only when its frontend templates are approved in `templates.registry.js`.
- **API:** `GET /admin/content-types` (filtered by the caller's permissions), `/:key` (definition for form generation), `/field-types`, `/:key/versions`, `/:key/enable|disable`.
- Roles can only grant permissions on registered content types (or `*`).
- Details and the "add a content type" checklist: `docs/content-types.md`.

## Content engine (Step 4)
- **One engine for every type:** `/admin/content/:type[/:id]` serves all registered content types. Behaviour comes from the definition (fields, slug, workflow, list columns, default sort); there is no per-module CRUD.
- **Storage:** `content_entries` (validated `data`, shared metadata, optimistic-lock `version`) and append-only `content_entry_versions`. Every content change is one revision; workflow steps are audited, not versioned.
- **Working copy vs live copy:** `status` describes the working copy. Publishing copies it into `live`, the only thing the public API will serve. Editing a published entry returns it to `draft` while the old live snapshot stays public until the new version is published or the entry is unpublished.
- **Workflow:** `draft -> in_review -> approved -> published`, `reject` back to draft, `unpublish` -> archived. Rules live in `workflow.js` (pure, unit-tested). `workflow.requireApproval` is per type. Approve/publish must name the `version` that was reviewed.
- **Safety:** required fields enforced on submit/approve/publish; references must exist, match the type and be live before the referrer is published; live or referenced entries cannot be deleted; slug changes on live entries need `publish`; Authors only ever see their own entries (404 otherwise).
- **Preview:** `POST .../preview` returns a signed token (default 30 min). `GET /preview?token=` serves the working copy in public shape, `no-store` + `noindex`.
- **Hooks for later steps:** `events.js` (`entry.published`, `entry.unpublished`, `slug.changed`, `entry.deleted`) for redirects and sitemap; `revalidate.js` pings `REVALIDATE_URL` (best effort); `references.js` reads `media_assets` / `taxonomy_terms` until Step 5 registers its own checkers.
- **Publish date (round 2, A2):** `POST .../publish` accepts an optional `publishedAt` (ISO date/datetime, never in the future) so imported posts keep their original date; it sets both the entry date (sorting) and the live snapshot date (sitemap `lastmod`). `POST .../published-at` corrects it later. Both need `publish` permission and are audited with the old and new date. Revisions only record content changes, so the audit log is the history of date changes.
- Details: `docs/content-engine.md`.

## Media library (Step 5, part 1)
`/api/v1/admin/media`. JPG/PNG/WebP up to 5 MB (EXIF stripped, WebP variants at 480/960/1600) and PDF up to 10 MB. SVG is not accepted yet.
`MEDIA_DRIVER=local` stores in `uploads/` (development); `s3` uses an S3-compatible bucket (serve it through a CDN or public-read policy).
Run `npm run migrate:up` after upgrading.

## Public API (Step 6)
`/api/v1/public`: `content/{type}`, `content/{type}/{slug}`, `pages/{slug}`, `menus/{location}`, `settings`, `redirects`, `sitemap.xml`, `robots.txt`, `POST enquiries`.
- A type is served only when its templates are `approved` in `templates.registry.js`. For local frontend work set `PUBLIC_ALLOW_UNAPPROVED_TEMPLATES=true`.
- The Next.js server sends `x-site-key: <REVALIDATE_SECRET>` to skip the rate limit (server side only, never in the browser).
- `GET taxonomies` and `GET taxonomies/{taxonomy}[?inUse=true]` list category/tag terms with a `count` of published entries (no ids). Tag these fetches `taxonomy`; publishing or unpublishing a type with public taxonomy fields also sends the `taxonomy` tag.
- Its revalidate endpoint receives `{ tags, paths }`; also tag fetches `menus`, `settings`, `taxonomy`, `redirects`, `media`.
- Serve `sitemap.xml` and `robots.txt` on the site domain with a Next.js rewrite.
- After upgrading run `npm run types:sync` (registers the new `page` type).

## Contact form (round 2, C)
`POST /api/v1/public/enquiries` requires `name`, `email`, `phone`, `company`, `message` and `consent`. Staff are emailed the details at `settings.enquiryRecipient`. **The email is only logged until a real provider is wired into `src/utils/mailer.js`.** Spam controls are the honeypot, the 5-per-hour rate limit and the Origin check; there is no CAPTCHA. Details and open client questions: `docs/enquiries.md`.

## Comments (round 2, B)
Visitors comment on published posts (`/public/comments`); nothing shows until approved under `/admin/comments` (`comments.manage`). This is a scope change from the original requirements. Run `npm run migrate:up` after upgrading: it adds the indexes and gives existing Admin roles the permission. Details: `docs/comments.md`.

## Postman
`postman/Austratech_CMS_postman_collection.json`. Set `baseUrl`, sign in with folder 1, then run the folders in order (select an image file in the upload requests).

## Rules
- Controllers never touch models directly; services own business logic.
- Permissions, publish state and visibility are never trusted from the client.
- Every request body/query/params goes through `validate()`.
- Production indexes and schema upgrades go through `migrations/`, not `autoIndex`.
