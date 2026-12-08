# Shelfdom

Scan your shelf. Trade books nearby.

Shelfdom is a mobile-first, installable web app for adult readers in Canada. `SPEC.md` is the single source of truth for what is built and why; `CLAUDE.md` describes the working rules.

**Status:** Milestone M1 (scaffold, tooling and design foundation) is built. See `SPEC.md` §9 for the roadmap.

## Stack

One Cloudflare Worker serves a Hono API under `/api/v1` and a static React 19 single-page app built with Vite. Data lives in Cloudflare D1 (SQLite). TypeScript strict, pnpm, Biome, Vitest and Playwright. Details and reasons: `SPEC.md` §3.

## Getting started

Requirements: Node.js 22.12 or newer, pnpm 10.

```bash
pnpm install
cp .dev.vars.example .dev.vars   # local Worker secrets (git-ignored)
cp .env.example .env             # optional build-time values (git-ignored)
pnpm dev                         # http://localhost:5173
```

`GET http://localhost:5173/api/health` should return `{"status":"ok", ..., "checks":{"db":"ok"}}` against the local D1 database that Wrangler creates automatically.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Vite dev server with the Worker running in workerd (port 5173) |
| `pnpm build` | Production build into `dist/`, then pre-renders the landing page and writes `_headers` and `robots.txt` |
| `pnpm preview` | Serves the production build locally in workerd (port 4173) |
| `pnpm lint` | Biome lint and format check (`pnpm format` applies fixes) |
| `pnpm typecheck` | TypeScript project build (`tsc -b`) |
| `pnpm test` | Unit and component tests with coverage thresholds |
| `pnpm test:workers` | API integration tests inside workerd with a local D1 |
| `pnpm e2e` | Playwright tests (Chromium, Firefox, WebKit) against `pnpm preview`; run `pnpm build` first |
| `pnpm lhci` | Lighthouse CI against `pnpm preview` (set `CHROME_PATH` if Chrome isn't installed) |
| `pnpm check:contrast` | Verifies every design-token colour pair meets WCAG AA |
| `pnpm check:bundle` | Verifies bundle-size budgets after a build |
| `pnpm check:licences` | Verifies production dependency licences |
| `pnpm assets:brand` | Regenerates the favicon, PWA icons and social image in `public/` |
| `pnpm db:migrate:local` | Applies D1 migrations locally (from M2) |

First-time E2E setup: `pnpm exec playwright install chromium firefox webkit`.

## Project layout

```text
src/shared/   code used by both the browser and the Worker (constants, enums, errors, ids, text, money, dates, schemas)
src/worker/   the Cloudflare Worker: Hono app, middleware, routes, libraries
src/web/      the React app: pages, components, styles (design tokens), i18n strings
public/       static files copied as-is (theme script, icons, social image)
scripts/      build and CI scripts (pre-render, contrast, bundle, licences, brand assets)
tests/        unit, component, integration (workerd) and end-to-end tests
```

## Rules worth knowing

- Never commit secrets. Local secrets live in `.dev.vars`; remote ones are set with `wrangler secret put`.
- Never log personal data (emails, message bodies, postal codes, tokens, cookies, images). Logging goes through `src/worker/lib/logger.ts`, which redacts these keys.
- Every user-facing string lives in `src/web/i18n/en.ts` (Canadian English).
- Test names start with the requirement ID or spec section they verify.

## Licences and attributions

Fonts: Cinzel, EB Garamond and Inter via @fontsource (SIL Open Font Licence 1.1). Icons: Lucide (ISC). Book data: Open Library. Postal area data © GeoNames, CC BY 4.0 (from M2).
