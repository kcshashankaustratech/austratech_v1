# Content types (developer guide)

Content types are **defined in code and synced to the database at deploy time**. The runtime reads the
database registry, so every API instance agrees on one versioned schema. Administrators manage entries;
they cannot change definitions, templates, layout or styling.

## Add a content type
1. Copy `src/modules/content-types/definitions/blog-post.js` to a new file and edit the fields.
2. Export it from `definitions/index.js`.
3. If it has a public page or section, add its template key(s) to `templates.registry.js` (`approved: false`).
4. `npm run types:sync -- --dry-run` and review the plan (CI should run this).
5. Build the Next.js template, then set `approved: true` in the same release. Until then the type is
   editable in the CMS but never exposed publicly (`publiclyAvailable: false`).
6. Deploy: run `npm run types:sync` as a release step. Grant roles access to the new type key.

## Field types
`text`, `richtext`, `number`, `boolean`, `date`, `datetime`, `url`, `email`, `select`, `multiselect`,
`image`, `file`, `reference` (to another content type), `taxonomy`, `group` (repeatable or single, one
level deep) and `json` (needs a written `justification`). `GET /admin/content-types/field-types` lists the
settings each type accepts. Unknown settings are rejected, so typos fail at deploy time.

Common settings: `label`, `helpText`, `required`, `default`, `public`, `indexed`, `unique`, `searchable`,
`visibleWhen`, `deprecated`.

- `public: true` is the only way a field reaches the public API. Group children inherit the group's value.
- `visibleWhen: { field, equals | in | notEmpty }` shows a field conditionally. Hidden fields are never
  required and their values are discarded on save.
- `indexed` / `unique` become partial MongoDB indexes per type (`getIndexSpecs`, applied in Step 4).

## Rich text
Stored as a ProseMirror/TipTap-style JSON document, never raw HTML. Only paragraphs, headings (2-4),
lists, blockquote, rule, line break and images (when `allowImages`) are accepted, with bold, italic,
underline, code and link marks. Links must be http(s), mailto, tel, `/relative` or `#anchor`.
If you would rather store sanitised HTML, change `richtext` in `fieldTypes.js` (one place).

## Validation modes
`draft` enforces formats but not `required` or minimum counts. `publish` enforces everything.
Use `getValidator(key, mode)` from `registry.service.js`; compiled validators are cached per version.

## Changing a definition safely
Every sync that changes a definition creates the next version plus an append-only snapshot in
`content_type_versions`. `diffDefinitions` marks a change **breaking** when stored data may stop
validating: field removed or retyped, option removed, a constraint tightened (required, max length,
min items...), or a required field added without a default.

- Prefer `deprecated: true` over removing a field.
- Breaking changes are refused unless you pass `--allow-breaking`, and should ship with a data migration
  (`npm run migrate:create`).
- Types removed from code are **retired and disabled**, never deleted.
- `enabled` is runtime state set in the admin; a sync never overwrites it.

## What Step 4 builds on
`getType`, `getValidator`, `collectReferences` (verify referenced entries, terms and media exist),
`toPublicData`, `getIndexSpecs`, `resolveContentType` middleware, and `type.definition.workflow`.
Entries should store the `version` of the type they were validated against.
