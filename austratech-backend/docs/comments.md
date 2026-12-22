# Blog comments

**Scope change:** comments are not in the original requirements document. They were added because the old blog has a comment form (Name, Email, Comment). Confirm with the client.

## Public (no login)
`POST /api/v1/public/comments`

| Field | Rule |
|---|---|
| postSlug | required; the post must be published |
| name | required, up to 100 characters, no HTML, no links |
| email | required, up to 200 characters, stored lower-case, never returned publicly |
| comment | required, up to 2000 characters, plain text, at most 2 links |
| consent | required, must be `true` |
| website | honeypot, must stay empty |

Returns `201 { data: { received: true } }`. 5 per hour per IP (counted separately from the contact form).

`GET /api/v1/public/comments?postSlug=&page=&limit=` returns approved comments, oldest first: `id`, `name`, `body`, `createdAt`.

The public blog list also carries `commentCount` (approved only).

## Moderation (`comments.manage`: Super Admin and Admin)
| Endpoint | Purpose |
|---|---|
| `GET /admin/comments?status=&post=&q=&page=&limit=` | list, newest first; `q` searches name, email and text |
| `GET /admin/comments/summary` | `{ pending }` for the dashboard |
| `PATCH /admin/comments/{id}` | `{ status: approved, rejected or spam }` |
| `DELETE /admin/comments/{id}` | delete one |
| `POST /admin/comments/erase` | `{ email }`: privacy request, deletes all comments from that address |

Every action is audited. The audit log never stores the commenter's name, email or text, so erasure is complete in the live database (backups age out separately).

## Behaviour
- Comments start as `pending`. `commentsAutoApprove: true` in `PATCH /admin/settings` publishes them immediately (default off).
- Comments of unpublished or deleted posts are hidden but kept; republishing shows them again.
- Spam is deleted 30 days after it is marked (TTL index on `purgeAt`). Restoring it cancels the deletion.
- The sender's IP is stored only as a keyed hash (keyed from `PREVIEW_TOKEN_SECRET`).
- Comments on a blog post are only accepted once the blog templates are approved (same rule as the rest of the public API).

## Notification
New comments are emailed to `settings.enquiryRecipient`. **Delivery is not live** until the provider work (D2).

## Frontend notes
- Render `name` and `body` as text, never as HTML.
- The consent text links to `/privacy`.
- Tag comment fetches `comments:<postSlug>` and `content:blog-post:<slug>`. Changes to approved comments send `comments`, `comments:<slug>` and the blog post tags.

## Open points
- No CAPTCHA; the controls are the honeypot, rate limit and Origin check. Links without `http://` or `www.` are not counted.
- No retention period is set for approved, pending or rejected comments. Confirm one with the client for the privacy policy.
