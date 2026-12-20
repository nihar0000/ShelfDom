# Runbook: restore the database

**Targets (SPEC.md §8.7):** recovery point within minutes using D1 Time Travel, or 24 hours from the nightly export; recovery time of 1 hour or less.

**Before anything else:** stop the damage. If code is writing bad data, roll the code back first (`rollback-release.md`). Note the time (UTC) when things went wrong: you'll restore to just before it.

## Option 1 (first choice): D1 Time Travel

Time Travel restores the database to any minute in the last 7 days (Workers Free) or 30 days (Workers Paid). It's an in-place restore: everything written after that minute is lost.

1. See what's available and get a bookmark for the moment before the incident:
   ```sh
   pnpm exec wrangler d1 time-travel info shelfdom-db --env production --timestamp=2027-01-15T13:55:00Z
   ```
2. Restore (the command asks for confirmation):
   ```sh
   pnpm exec wrangler d1 time-travel restore shelfdom-db --env production --timestamp=2027-01-15T13:55:00Z
   ```
   The output includes a bookmark for the state *before* the restore, so a restore can itself be undone.
3. Run the smoke tests and spot-check the data that was damaged:
   ```sh
   pnpm exec tsx --tsconfig tsconfig.node.json scripts/smoke-test.ts https://<APP_DOMAIN>
   ```

## Option 2: restore from a nightly backup

Use this when the moment you need is older than Time Travel allows, or the database itself is gone.

1. **Download** the newest good artifact `d1-backup-production-YYYY-MM-DD` from the GitHub Actions run of `Backup` (or `d1-production-predeploy-<tag>` from the `Deploy` run before the bad release).
2. **Decrypt** on your own computer with the private age key from the password manager (never upload the key anywhere):
   ```sh
   age -d -i shelfdom-backup.key -o backup.sql.gz backup.sql.gz.age
   gunzip backup.sql.gz
   ```
3. **Create a fresh database** and import into it (don't import into the damaged one):
   ```sh
   pnpm exec wrangler d1 create shelfdom-db-restore
   pnpm exec wrangler d1 execute shelfdom-db-restore --remote --file backup.sql
   ```
4. **Point production at it:** put the new `database_id` (and name) in `env.production.d1_databases` in `wrangler.jsonc`, commit, and release as usual (tag, approve). Any migrations newer than the backup run in the release.
5. Run the smoke tests, then delete the local `backup.sql` files.

## Monthly restore drill (on staging)

Proves the backups work. Record each drill in the table below.

1. Run the `Backup` workflow manually for **production** and download its artifact (before launch, use **staging**).
2. Decrypt it as in Option 2, step 2.
3. Import into staging (this replaces staging data, which is fine):
   ```sh
   pnpm exec wrangler d1 execute shelfdom-db-staging --remote --env staging --file backup.sql
   ```
   If the import fails because tables already exist, create a scratch database instead (`wrangler d1 create shelfdom-db-drill`), import there, check row counts, then delete it.
4. Run the smoke tests against staging and compare a few row counts with production (`SELECT count(*) FROM users`, `copies`, `trades`).
5. Delete the decrypted files and fill in a row below.

| Date | Backup used | Duration | Result | By |
|---|---|---|---|---|
| | | | | |
