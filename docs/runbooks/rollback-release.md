# Runbook: roll back a release

**When:** a release is live and something is wrong: errors spiking in Sentry, a broken journey, failing smoke tests. (`deploy.yml` already rolls back automatically when its own smoke tests fail.)

**Why it's safe:** a code rollback swaps the running Worker back to an earlier version in seconds and never touches the database. Migrations are backward-compatible (SPEC.md §8.6), so the previous code runs against the current schema.

## Steps

1. **See the recent versions** (newest first):
   ```sh
   pnpm exec wrangler deployments list --env production    # or --env staging
   ```
2. **Roll back.** With no version ID it goes to the previous version; name one to go further back:
   ```sh
   pnpm exec wrangler rollback --env production --message "Rollback: <what broke>"
   pnpm exec wrangler rollback <version-id> --env production --message "..."
   ```
3. **Check it worked:**
   ```sh
   pnpm exec tsx --tsconfig tsconfig.node.json scripts/smoke-test.ts https://<APP_DOMAIN>
   ```
   `/api/health` shows the running `version`; it should match the version you rolled back to.
4. **Watch** Sentry and Workers Logs (`pnpm exec wrangler tail --env production`) for 15 minutes.
5. **Record** what happened in the incident notes (see `incident-response.md`) and open an issue for the fix.

## Then fix forward

- Fix the bug on a branch, let CI pass, merge, check staging, then tag a new release. Don't re-tag the broken version.
- **If the problem is in the data or a migration**, a code rollback won't undo it. Schema problems are fixed forward with a new migration. If data was damaged, see `restore-database.md`.

## Things a rollback does not undo

- Database changes (migrations, rows written by the new code).
- Emails and push notifications already sent.
- Static files: the rolled-back version serves its own assets, but members with the newer app open keep it until they refresh. The "A new version is ready" prompt (§5.9) brings them to the running version.
