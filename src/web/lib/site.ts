/**
 * Deployment facts baked into the web bundle at build time from the Worker
 * environment being built (`vite.config.ts` → `__SITE__`), so static pages show
 * the same domain, mailing address and legal versions the Worker serves.
 */
export interface SiteInfo {
  appDomain: string;
  mailingAddress: string;
  termsVersion: string;
  privacyVersion: string;
}

declare const __SITE__: SiteInfo;

/** Read at render time: `scripts/prerender.tsx` sets `globalThis.__SITE__` before rendering. */
export function siteInfo(): SiteInfo {
  return __SITE__;
}

/** Replace `{{KEY}}` placeholders in page content with this deployment's values. */
export function fillPlaceholders(text: string, site: SiteInfo = siteInfo()): string {
  const values: Record<string, string> = {
    APP_DOMAIN: site.appDomain,
    CONTACT_MAILING_ADDRESS: site.mailingAddress,
    LEGAL_TERMS_VERSION: site.termsVersion,
    LEGAL_PRIVACY_VERSION: site.privacyVersion,
  };
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key: string) => values[key] ?? match);
}
