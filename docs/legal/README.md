# Legal drafts (for lawyer review)

These files are **drafts written by the development team, not legal advice** (SPEC.md A-11). A Canadian lawyer must review them before public launch (M6 exit criterion 6).

- `terms.md` → served at `/terms`
- `privacy.md` → served at `/privacy`
- `guidelines.md` → served at `/guidelines`

The site renders these files directly, so the reviewed text is exactly what members read. Placeholders in double braces are filled at build time from the Worker environment (`wrangler.jsonc`): `{{APP_DOMAIN}}`, `{{CONTACT_MAILING_ADDRESS}}`, `{{LEGAL_TERMS_VERSION}}`, `{{LEGAL_PRIVACY_VERSION}}`.

## Publishing a new version

1. Edit the Markdown file.
2. Set `LEGAL_TERMS_VERSION` or `LEGAL_PRIVACY_VERSION` (a date, `YYYY-MM-DD`) in `wrangler.jsonc` for every environment. Members accept the current version at onboarding, and the version is stored with their acceptance.
3. Deploy. The pages are pre-rendered at build time.

Supported formatting: `#`, `##`, `###` headings, paragraphs, `-` and `1.` lists, `**bold**`, `[links](url)`. Nothing else (no tables or HTML).
