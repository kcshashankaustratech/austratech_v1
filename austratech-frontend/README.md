# Austratech public website frontend

React + Vite + Tailwind CSS frontend for the supplied Austratech CMS API. It is a separate app; it does not replace or modify the backend.

## 1. Run the backend in WSL

Open WSL and go to your backend directory. For example:

```bash
cd ~/projects/austratech-backend
npm install
npm run dev
```

Keep this terminal running. The API should be available at `http://localhost:4000/api/v1`.

## 2. Enable the public templates in the backend

The supplied backend currently marks every frontend template as `approved: false` in:

`src/modules/content-types/templates.registry.js`

The public API checks this flag before exposing content. After reviewing the frontend templates, change the relevant entries to `approved: true` (page-detail, blog-list, blog-detail, service-list, service-detail, project-list, project-detail, team-list, testimonial-cards, partner-logos). Restart the backend and run the content type sync if your deployment workflow requires it. Only approve a template when its page implementation is ready.

Also ensure the content types have been synced and the entries are published. Draft entries are deliberately not returned by public endpoints.

## 3. Configure backend CORS

The Vite app uses port 3000. In the backend `.env`, make sure `CORS_ORIGINS` includes:

```env
CORS_ORIGINS=http://localhost:3000,http://localhost:3001
```

Restart the backend after changing `.env`.

## 4. Run the frontend in WSL

Extract this project into a sibling folder, for example `~/projects/austratech-frontend`, then:

```bash
cd ~/projects/austratech-frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Vite binds to `0.0.0.0`, which works with WSL localhost forwarding.

If the backend is not reachable at `localhost:4000` from the browser, set `VITE_API_URL` in `.env` to the backend URL reachable from your browser, then restart Vite. This variable is public and must never contain secrets.

## 5. Verify the API before debugging the UI

From WSL:

```bash
curl -i http://localhost:4000/api/v1/health
curl -i http://localhost:4000/api/v1/public/settings
curl -i http://localhost:4000/api/v1/public/pages/home
curl -i http://localhost:4000/api/v1/public/content/service?limit=3
curl -i http://localhost:4000/api/v1/public/content/blog-post?limit=3
```

Expected successful responses use `{ "data": ... }`; content lists may also include `meta`. A 404 `Content not found` for a type/page usually means its template is not approved, the type is not publicly available, or the entry has not been published. A browser CORS error means the exact frontend origin is missing from `CORS_ORIGINS`.

## API integration notes

- The API client is centralized in `src/lib/api.js`.
- Public content endpoints are used; no admin token is exposed in the browser.
- The contact form submits to `POST /public/enquiries` with the required consent and honeypot fields.
- Images use the expanded media object's `url` property.
- Rich text is rendered from the backend's structured JSON document, not injected as raw HTML.
- Header menu and public site settings are loaded from the backend, with safe fallbacks if not configured.

## Build

```bash
npm run build
npm run preview
```

The generated production files are in `dist/`.


## Updated Austratech branding and footer

The website header and footer now use extracted transparent logo assets from the supplied Social ZIP:
- `public/images/austratech-logo-light.png` for the light header.
- `public/images/austratech-logo-dark-horizontal.png` for the dark footer.

The footer includes the legacy site's company summary, navigation, email, social profiles and five office address blocks. The legacy site repeated the Australian phone number for the USA, UK and Sweden; those numbers are reproduced as legacy footer data and should be confirmed before production. The India and Australia numbers were listed separately on the old site.

Public settings from the CMS still override the default company name, tagline/footer text, email, phone and address where supported.


Compatibility fix: social links use text marks instead of brand icon exports, which are not provided by current lucide-react releases.
