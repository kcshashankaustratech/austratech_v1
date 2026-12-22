# Enquiries (contact form)

## Public submission: `POST /api/v1/public/enquiries`
| Field | Rule |
|---|---|
| name | required, up to 100 characters |
| email | required, up to 200 characters |
| phone | required, 7 to 20 characters: digits, `+`, spaces, `-`, `(` `)`, with at least one digit |
| company | required, up to 100 characters |
| message | required, up to 3000 characters |
| consent | required, must be `true` |
| website | honeypot, must stay empty |

A valid submission returns `201 { data: { received: true } }`. Enquiries are deleted 24 months after submission (TTL index).

## Notification email
Sent to `enquiryRecipient` (`PATCH /api/v1/admin/settings`), with the visitor's address as reply-to. If the setting is empty, a warning is logged and nothing is sent. A mail failure never loses the enquiry.

- **Delivery is not live yet.** `src/utils/mailer.js` logs in development and only warns in production. The provider work (D2) must send `text` and `replyTo`.
- The email contains personal data. Copies in the mailbox are **not** covered by the 24-month deletion, so the business needs its own mailbox retention rule and should reflect it in the privacy policy.

## Spam protection
Honeypot, 5 requests per hour per IP, and rejection of browser requests from origins not in `CORS_ORIGINS`. reCAPTCHA / Turnstile is **not** implemented. The rate limit counts rejected submissions too, and its counter is in memory (per process, reset on restart).

## Admin
`GET /api/v1/admin/enquiries?q=` searches name, email, company and phone. Phone search matches the text as typed (spaces included). Enquiries saved before phone and company became required may not have them.

## Frontend notes
- Keep the "Don't like forms? Email us" `mailto:` link.
- The consent text links to `/privacy`.

## To confirm with the client
1. Phone and company are **required** (matches the old form, differs from the addendum default).
2. The notification recipient (probably `info@austratech.com.au`).
3. Whether CAPTCHA is wanted (the old footer mentions reCAPTCHA).
