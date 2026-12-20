# Shelfdom: project instructions for Claude Code

Shelfdom is a mobile-first, installable web app (PWA) for adult readers (18+) in Canada. A member photographs a bookshelf, AI reads the spines and builds a digital library, and the library becomes local marketplace supply: members list books, keep wanted lists, see demand, make offers and trade in person. Lending tracking, a collection rarity score (the Crest) and spoken book backstories (Tales) bring people back.

## Current status (handoff from a claude.ai planning chat, 2026-12-05)

- **Phase 1 is complete.** `SPEC.md` was approved by the founder on 2026-12-06 (v1.0; see the §13.8 changelog for later amendments).
- **Phase 2 is in progress.** M1 to M4 are approved (M2 on 2026-12-10, including staging migrations and Google sign-in on staging; M3 on 2026-12-15; M4 on 2026-12-18 with spec amendments 1.0.6 and 1.0.7, all 7 acceptance criteria met; M5 on 2026-12-19 with spec amendments 1.0.8 and 1.0.9, all 7 acceptance criteria met locally). M6 approved on 2026-12-20 with spec amendment 1.0.10. Open M6 criteria are founder tasks: Q-01 domain, lawyer review, production setup and secrets, a first end-to-end deploy, backup and restore drill, screen-reader pass, and PERF-02 confirmed in CI.
- Staging (`shelfdom-staging.shelfdom.workers.dev`) runs all of M5 (deployed 2026-12-19, with the remote D1 migration `0002_tale_reports.sql` applied and `UNSUBSCRIBE_SIGNING_KEY` set) with all seven deployed secrets set, including `VAPID_PRIVATE_KEY_JWK` (the matching public key is in the staging vars of `wrangler.jsonc`), including `GEMINI_API_KEY` on the Gemini free tier (D-08), and the `shelfdom-jobs-staging` queue plus its dead-letter queue. Email sign-in on staging can't deliver until a domain is verified in Resend (Q-01); `ADMIN_EMAILS` on staging is still a placeholder (needed for `/admin`, built in M5). `VAPID_SUBJECT` is still the placeholder `mailto:hello@example.com`; set a real contact address once Q-01 (domain) is settled.
- Founder answers to Q-02 to Q-07 are recorded as D-08 to D-13 in `SPEC.md` §0.2; A-01 to A-15 are accepted (D-14). **Q-01 (domain) is still open.**

## The workflow (strict, spec-driven)

1. `SPEC.md` is the single source of truth. Read the sections relevant to the current task before writing code. It is long, so read it by section (the table of contents is at the top) rather than all at once.
2. Do **not** write application code until the founder replies **"Approved"** (with or without revisions).
3. Build **one milestone at a time**, in order M1 → M6 (`SPEC.md` §9). Don't start the next milestone until the founder says to proceed.
4. Implement every schema, route, design token and security control exactly as specified. Cite section and requirement IDs (for example `§4.4.3`, `FR-OFF-07`) in milestone reports, and start test names with the requirement ID they verify.
5. If the spec has to change: stop, explain why in plain language, update `SPEC.md` first (including the §13.8 changelog), get approval, then write the code.
6. **Production-ready code only:** full TypeScript types, error handling, validation, responsive and accessible UI. No placeholder logic, no mock branches in production code, no `TODO` shortcuts. Test doubles live only under `tests/`.
7. At the end of each milestone: list every created or modified file with its path, give setup and verification commands, check off each acceptance criterion with evidence (test output), then ask before proceeding.
8. On the final milestone (M6), complete the production readiness checklist in `SPEC.md` §9.7.

## Confirmed decisions (`SPEC.md` §0.2)

- **D-01** Trades are completed in person (cash or Interac e-Transfer). No in-app payments, shipping or trade fees in v1.
- **D-02** Shelf scanning uses the Gemini API free tier at launch (model set by `GEMINI_MODEL`, default `gemini-3.5-flash-lite`), moving to the paid tier later (Q-02).
- **D-03** Accounts are 18+ only.
- **D-04** v1 scope: core MVP + Tales + lending tracker + seller demand signals + buyer wanted lists.
- **D-05** One member role that both buys and sells, plus an admin role for moderation.
- **D-06** Name "Shelfdom". Antiquarian-library theme (medieval, never futuristic or plain): the theme lives in decoration, never in usability.
- **D-07** Infrastructure budget as close to $0/month as possible.

## Stack and hard constraints (`SPEC.md` §3)

- One Cloudflare Worker: Hono API under `/api/v1` + static React 19 SPA (Vite with `@cloudflare/vite-plugin`) + D1 (SQLite via Drizzle) + Queues + Cron Triggers + the Rate Limiting binding. TypeScript strict, pnpm, Biome, Vitest (+ `@cloudflare/vitest-pool-workers`), Playwright.
- The Workers Free plan gives each request **10 ms of CPU** and **50 subrequests**. Therefore: no server-side React rendering, no password hashing, no image processing on the server, batch D1 writes, paginate lists (§3.8 rule 4).
- Passwordless sign-in only (Google OAuth + email link) with the custom session design in §6.2.
- Shelf photos are never stored or logged. Location is stored only as the 3-character postal FSA.
- Never log personal data: emails, message bodies, postal codes, tokens, cookies, images.

## Commands (created in M1)

`pnpm dev` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:workers` · `pnpm build` · `pnpm e2e` · `pnpm lhci` · `pnpm db:migrate:local`

## Safety rails

- Never commit secrets. Local secrets go in `.dev.vars` (git-ignored); remote secrets via `wrangler secret put`.
- Ask the founder before: pushing to a remote, deploying (`wrangler deploy`), applying remote D1 migrations, creating cloud resources, or anything that could cost money (for example enabling Gemini billing).
- Keep `SPEC.md` and the code in sync. The spec wins until it is formally changed.

## Working with the founder

- Explain decisions and trade-offs in plain, beginner-friendly language, and define jargon the first time it appears.
- Use Canadian English (colour, centre, catalogue). Currency is CAD.
- Keep milestone reports concise; tables are welcome.
