# Zenmo UI

Vue 3 front-end for [Zenmo](https://github.com/aliandr13/zenmo-back) — spending and credit card tracking. Uses the Zenmo REST API with JWT authentication.

## Setup

Requires **Node.js `^22.22.0` or `>=24.11.0`** (see `engines` in `package.json`; Vite 8 and Vue Router 5's tooling need it).

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure API URL** (optional)

   Copy `.env.example` to `.env` and set `VITE_API_URL` if your backend is not at `http://localhost:8080`. For a setup that proxies `/api` on the same host (Caddy in the Docker image), use `VITE_API_URL=relative` in the **production build** (see Docker below).

3. **Run the Zenmo backend**

   See the [Zenmo README](https://github.com/aliandr13/zenmo-back) for database setup and `mvn spring-boot:run`.

## Develop

```bash
npm run dev
```

Open the URL shown (e.g. http://localhost:5173). Register or log in, then use Dashboard, Accounts, Transactions, Bills, and Categories.

**Confirming an email address:** while the API sends email (locally to Mailpit, see the `zenmo-back` README), a banner
asks users to confirm their address. The link in the email opens `/confirm-email#token=…`.

**Resetting a password:** also only while the API sends email. "Forgot password?" on the login page opens
`/forgot-password`; the link in the email opens `/reset-password#token=…`.

## Build

```bash
npm run build
npm run preview   # preview production build
```

## Test, lint and format

```bash
npm test               # component tests (Vitest)
npm run lint           # ESLint (eslint.config.ts); npm run lint:fix fixes what it can
npm run format         # Prettier rewrites the files (.prettierrc.json)
npm run format:check   # Prettier check only, as in CI
```

CI runs `lint`, `format:check`, `test` and `build` on pull requests and `main`. ESLint uses the recommended presets
(`eslint-plugin-vue` `flat/recommended`, `@vue/eslint-config-typescript`, `@vitest/eslint-plugin` for specs) and leaves
formatting to Prettier.

## Versioning

The app version is `version` in `package.json`. Vite injects it at build time as `__APP_VERSION__` (`define` in
`vite.config.ts`), and the app shows it in the footer of every signed-in page (e.g. "Zenmo v0.0.1"). Bump the patch
part once per backlog item, as the last change on the feature branch:

```bash
npm version patch --no-git-tag-version   # updates package.json and package-lock.json, no git tag
```

## Docker

The `Dockerfile` is a two-stage build: **Node 22.24** (`node:22.24-alpine`) runs `npm ci` and `npm run build`; **Caddy 2** serves the static `dist` output from `/srv` with SPA routing (`try_files` → `index.html`), `encode gzip`, security and cache headers (below), and **reverse-proxies `/api/*`** to the Compose service `api:8080` so the browser can use one origin.

- [`caddy/Caddyfile`](caddy/Caddyfile), the image's default: **HTTPS** for `zenmo.fyi` with **Let’s Encrypt** (automatic). Publish **443**, open firewall **80** and **443**, and set **`CADDY_ACME_EMAIL`** for ACME account contact (**required**: Caddy doesn’t start without it). Certificate and renewal state persist in Caddy’s **`/data`** volume (the full-stack `docker-compose.yml` in `zenmo-back` mounts **`caddy_data`** there).
- [`caddy/Caddyfile.dev`](caddy/Caddyfile.dev): **HTTP on port 80** only, for local use. Mount it over `/etc/caddy/Caddyfile`.

Both import [`caddy/zenmo-app.caddy`](caddy/zenmo-app.caddy), which also serves **`GET /health`** for uptime monitors: `200` `{"status":"UP"}`, `503` when the database is down, `502` when the API is down. Nothing else under the API's `/actuator` is reachable through Caddy.

**Security headers** ([`caddy/security-headers.caddy`](caddy/security-headers.caddy)) go on every response, errors included: a Content Security Policy that allows only same-origin files and API calls, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`. HSTS is only in the production `Caddyfile`. The CSP blocks inline scripts and inline `<style>` / `style="…"` in HTML (Vue's `:style` works), so a new CDN, external font or image host must be added to it. `npm run dev` doesn't send these headers: check such changes in the Docker image.

**Caching:** the hashed files under `/assets/` are `immutable` for a year (a missing one is a 404 with `no-store`); `index.html`, the SPA routes and the files from `public/` (favicon) are `no-cache`, so the browser revalidates them and picks up a release on the next load.

`VITE_API_URL` is a **build-time** argument (Vite embeds it in the bundle). Change it only by rebuilding the image.

- **`relative`** — same-origin requests to `/api/...` (use with the Caddy proxy above).
- **Absolute URL** — e.g. `https://api.example.com` when the API is on another host (no proxy). Also set **`ZENMO_CSP_CONNECT_SRC`** to that origin on the running container (e.g. `-e ZENMO_CSP_CONNECT_SRC=https://api.example.com`), or the Content Security Policy blocks the calls.

### Build and run locally

```bash
# default API URL in the bundle: http://localhost:8080
docker build -t zenmo-ui .

# same-origin /api via Caddy (typical full-stack Compose)
docker build -t zenmo-ui --build-arg VITE_API_URL=relative .

# split host: point the SPA at another API
docker build -t zenmo-ui --build-arg VITE_API_URL=https://api.example.com .

# with an absolute VITE_API_URL (the default included), add: -e ZENMO_CSP_CONNECT_SRC=<API origin>
docker run --rm -p 8080:80 -v "$PWD/caddy/Caddyfile.dev:/etc/caddy/Caddyfile:ro" zenmo-ui
```

### Full stack (`zenmo-back` Compose)

The `docker-compose.yml` in the `zenmo-back` repository (run `docker compose` from `zenmo-back/`) runs the **zenmo-ui** image from GHCR. For same-origin `/api`, that image must be built with **`VITE_API_URL=relative`** (see the Actions variable above). Compose maps **`HTTP_PORT`** (default **80**) and **`HTTPS_PORT`** (default **443**) to Caddy and keeps the API **internal** (reachable only via `/api` and `/health` on the UI ports). If you do not use the bundled proxy, build your own image with a different `VITE_API_URL` (Compose only pulls GHCR images; it does not build). Compose needs **`CADDY_ACME_EMAIL`** set in every setup (any address will do for plain HTTP, which doesn’t use it). To serve on another port:

```bash
CADDY_ACME_EMAIL=you@domain.tld HTTP_PORT=8080 docker compose up
```

**Local, plain HTTP:** mount the dev config over the image's one:

```yaml
# under ui.volumes:
#   - ../zenmo-ui/caddy/Caddyfile.dev:/etc/caddy/Caddyfile:ro
```

**HTTPS in production:** the image's own config serves `zenmo.fyi`; set your email:

```bash
CADDY_ACME_EMAIL=you@domain.tld docker compose up -d
```

## GitHub Actions and GHCR

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs lint, format check, tests and build on pull requests and on `main`. Images are published only for a **release**: when a tag `vX.Y.Z` is pushed to a commit on `main` (or a GitHub Release is created with target `main`, which creates the tag; with another target the Release is left without an image), [.github/workflows/docker-publish.yml](.github/workflows/docker-publish.yml) checks that the tag equals `version` in `package.json`, runs CI on the tagged commit, builds the image, pushes it to **GitHub Container Registry** and creates the GitHub Release with generated notes (if it doesn't exist yet):

- `ghcr.io/<lowercase-owner>/zenmo-ui:X.Y.Z` and `:latest` (`latest` only for the highest tag, so rebuilding an older release doesn't move it back)

To release, after the version bump is merged:

```bash
git checkout main && git pull
tag="v$(jq -r .version package.json)" && git tag "$tag" && git push origin "$tag"
```

In `zenmo-back/docker-compose.yml`, `ZENMO_UI_VERSION` pins the image version (default `latest`).

Configure a repository **Actions variable** `VITE_API_URL` (Settings → Secrets and variables → Actions → Variables): set **`relative`** if production serves this image with Caddy proxying `/api` to the backend; otherwise set the full API base URL (e.g. `https://api.example.com`). If unset, the workflow uses `http://localhost:8080` (pipeline smoke tests only).

Log in to GHCR and run a published image:

```bash
echo <GITHUB_PAT> | docker login ghcr.io -u <github-username> --password-stdin
docker run --rm -p 3000:80 ghcr.io/<owner>/zenmo-ui:latest
```

## Stack

- Vue 3 (Composition API) + TypeScript
- Vite
- Vue Router (auth guard for protected routes)
- Pinia (auth store)
- API client with token refresh on 401: the access token is kept in memory only; the refresh token is an HttpOnly
  cookie set by the API (never readable by JavaScript), so the session survives page reloads
