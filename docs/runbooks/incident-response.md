# Runbook: incident response

An **incident** is anything that stops members from using Shelfdom safely: the site is down, a journey is broken, data is wrong or exposed, or someone is being harmed through the app.

## Severity levels

| Level | Examples | Respond |
|---|---|---|
| **SEV-1** | Site down; personal data exposed; sign-in broken for everyone; a member in danger | Immediately, any hour |
| **SEV-2** | A core journey broken (scan, offers, messages); errors for many members; a free-tier limit reached so features stop | Within 2 hours, waking hours |
| **SEV-3** | A minor feature broken; slow pages; a single member's problem | Next working day |

## Where alerts come from

- **UptimeRobot** emails after 2 failed checks of `/api/health` in a row (every 5 minutes).
- **Sentry** emails on new errors from the Worker or the browser.
- **Admin notifications** in `/admin`: failed background jobs (`ops_job_failed`) and budget warnings.
- **Members**, through the contact address or reports.

## First steps (any severity)

1. **Write down the time** (UTC) and what you see. Keep short notes as you go: they become the write-up.
2. **Confirm it:** open the site on your phone; run
   `pnpm exec tsx --tsconfig tsconfig.node.json scripts/smoke-test.ts https://<APP_DOMAIN>`.
3. **Look at what changed:** a release in the last few hours? Then roll it back first and investigate after (`rollback-release.md`).
4. **Check the dashboards:**
   - Workers Logs, or live: `pnpm exec wrangler tail --env production`
   - Sentry for the error and its first appearance
   - Cloudflare → Workers & Pages → shelfdom → Metrics (errors, CPU), and D1 → shelfdom-db (reads, writes, storage)
   - Cloudflare status page and Google, Resend and Open Library status pages for outages upstream
5. **Stop the harm**, then fix: roll back, turn a feature off with its variable (for example `AFFILIATE_ENABLED=false`), suspend an abusive account in `/admin`, or restore data (`restore-database.md`).

## Specific situations

| Situation | Do this |
|---|---|
| **Personal data exposed** (SEV-1) | Stop the exposure (rollback or remove the content). Rotate any secret involved (`rotate-secrets.md`). Under PIPEDA, a breach with a "real risk of significant harm" must be reported to the Office of the Privacy Commissioner of Canada and to the people affected as soon as feasible, and every breach must be recorded for 24 months. Get legal advice the same day. |
| **A member is in danger** | Tell them to call 911. Preserve the evidence (reports, messages) and suspend the other account. Cooperate with police through a formal request. |
| **Free-tier limit reached** (Workers requests, D1 reads/writes, Gemini, Resend) | Features degrade by design (scan limits, email budget). Check usage in the dashboards; if it's real growth, decide on the paid plan (it costs money: founder decision). If it's abuse, block it with a Cloudflare WAF rule. |
| **Sign-in emails not arriving** | Resend dashboard → logs and domain status (SPF, DKIM, DMARC). Google sign-in still works meanwhile. |
| **Scans failing** | Gemini status and quota in Google AI Studio; `GEMINI_DAILY_REQUEST_BUDGET` in the logs. Barcode and search adding still work. |

## Communication

- **SEV-1 or SEV-2 longer than 30 minutes:** put a short note on the site (an announcement in the next release, or social channels) saying what's affected and that you're on it. No technical detail, no blame.
- **Data incidents:** email the affected members directly once the facts are clear: what happened, what data, what you've done, what they should do.
- Never share personal data, tokens or log excerpts with personal data in any message.

## After the incident

Within a week, write a short note (date, duration, impact, cause, what fixed it, what will stop it happening again) and file issues for the follow-ups. Blame-free: the question is what let it happen, not who.

## Weekly check (every Monday, 10 minutes)

Compare Cloudflare usage with the free-plan limits in SPEC.md §3.3, so limits never surprise you:

- Workers: requests per day (100,000 limit), CPU time errors
- D1: rows read and written per day, storage
- Queues: operations
- Gemini: requests per day against the free-tier limit
- Resend: emails per day and per month
- Sentry: event quota

Also: the `Backup` workflow ran every night; the DLQ (failed jobs) is empty in `/admin`; and run `scripts/goal-metrics.sql` for the product goals (§1.2).
