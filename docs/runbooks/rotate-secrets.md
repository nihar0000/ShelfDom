# Runbook: rotate secrets

**When:** at once on any suspected leak (a secret in a log, a commit, a screenshot, a lost laptop), and once a year for everything (SPEC.md §6.8).

**Ground rules**
- Set Worker secrets with `wrangler secret put`, which reads the value from your terminal so it never lands in shell history or a file. Never paste a secret into chat, an issue or a commit.
- Rotate staging and production separately: they never share a secret.
- After rotating, the Worker picks up the new value on its next request; no redeploy is needed for Worker secrets.
- Check afterwards that `/api/health` is 200 and Workers Logs show no `CONFIG_INVALID`.

```sh
pnpm exec wrangler secret put <NAME> --env production    # or --env staging
```

## Worker secrets

| Secret | How to make a new one | What members notice |
|---|---|---|
| `GOOGLE_CLIENT_SECRET` | Google Cloud console → APIs & Services → Credentials → the OAuth client → add a secret, set it, then delete the old one | Nothing |
| `GEMINI_API_KEY` | Google AI Studio → create a key, set it, then delete the old key | Nothing |
| `GOOGLE_BOOKS_API_KEY` | Google Cloud console → Credentials → create a key restricted to the Books API, set it, delete the old one | Nothing |
| `RESEND_API_KEY` | Resend → API keys → create (sending access only), set it, then revoke the old key | Nothing |
| `TURNSTILE_SECRET_KEY` | Cloudflare dashboard → Turnstile → the widget → rotate secret | Nothing |
| `LOG_HASH_SALT` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` | Nothing. Hashed IDs in logs change, so logs from before and after can't be matched up. |
| `UNSUBSCRIBE_SIGNING_KEY` | Same command as above | Unsubscribe links in emails already sent stop working; members can still change email settings in the app. |
| `VAPID_PRIVATE_KEY_JWK` | `pnpm exec tsx scripts/generate-vapid-keys.ts --put production`, then put the printed public key in `VAPID_PUBLIC_KEY` in `wrangler.jsonc` and release | Push notifications stop until each member turns them on again (browsers tie subscriptions to the key pair). Only rotate on a real leak. |

## GitHub Actions secrets

| Secret | How |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → roll the token (permissions: Workers Scripts, D1, Queues edit, this account only). Update it in both GitHub Environments. |
| `BACKUP_AGE_RECIPIENT` | `age-keygen -o shelfdom-backup.key` on your own computer. Save the key file in the password manager, put the printed public key in this secret. **Keep the old private key**: older backups still need it. |

## If a member's session or account is at risk

Rotating secrets doesn't sign anyone out: sessions are stored in the database. To sign everyone out, run `DELETE FROM sessions;` with `wrangler d1 execute shelfdom-db --remote --env production --command "..."`. Members simply sign in again.

## Record

Add a line to the incident notes (or, for yearly rotation, the table below): date, which secrets, by whom.

| Date | Secrets rotated | Reason | By |
|---|---|---|---|
| | | | |
