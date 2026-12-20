/**
 * Build-time pre-rendering (SPEC.md §7.1): renders the landing page into
 * `dist/client/index.html` and each static page into `dist/client/<page>.html`,
 * with their SEO head tags (§7.4), writes
 * `dist/client/_headers` from the same function the Worker uses (§6.5) plus the
 * caching policy for static files (§7.2), and writes `robots.txt` with the
 * sitemap location (§7.4).
 * Run after `vite build` (see the `build` script): `tsx --tsconfig tsconfig.node.json
 * --import ./scripts/raw-import-hooks.mjs scripts/prerender.tsx`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { AppProviders } from "../src/web/app.tsx";
import { en } from "../src/web/i18n/en.ts";
import { NOINDEX_PATHS, PRERENDERED_PATHS, routes } from "../src/web/router.tsx";

type PrerenderedPath = (typeof PRERENDERED_PATHS)[number];

import type { SiteInfo } from "../src/web/lib/site.ts";
import { buildSecurityHeaders } from "../src/worker/middleware/security-headers.ts";
import { escapeHtml } from "../src/worker/seo/escape.ts";
import { headTags, type SeoPage } from "../src/worker/seo/head.ts";
import { landingJsonLd } from "../src/worker/seo/jsonld.ts";

const clientDir = fileURLToPath(new URL("../dist/client/", import.meta.url));
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Default to the Worker environment just built (vite build --mode staging selects
// env.staging), so headers, canonical URLs and page facts match where the build deploys.
const builtWorkerConfig = fileURLToPath(new URL("../dist/shelfdom/wrangler.json", import.meta.url));
const builtVars: Record<string, string> = existsSync(builtWorkerConfig)
  ? ((JSON.parse(readFileSync(builtWorkerConfig, "utf8")) as { vars?: Record<string, string> })
      .vars ?? {})
  : {};
const appDomain = process.env.PRERENDER_APP_DOMAIN ?? builtVars.APP_DOMAIN ?? "localhost:5173";
const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(appDomain) ? "http" : "https";
const origin = `${scheme}://${appDomain}`;

// The value Vite's `define` bakes into the client bundle (src/web/lib/site.ts).
(globalThis as { __SITE__?: SiteInfo }).__SITE__ = {
  appDomain,
  mailingAddress: builtVars.CONTACT_MAILING_ADDRESS ?? "",
  termsVersion: builtVars.LEGAL_TERMS_VERSION ?? "",
  privacyVersion: builtVars.LEGAL_PRIVACY_VERSION ?? "",
};

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
  "&#39;": "'",
};

/** The page's H1 text from rendered markup (static pages title themselves after it). */
function headingOf(markup: string, path: string): string {
  const match = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(markup);
  if (!match?.[1]) throw new Error(`Pre-rendered ${path} has no <h1>`);
  return match[1].replace(/<[^>]+>/g, "").replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? e);
}

/** §7.4 head tags for a pre-rendered path. */
function pageHead(path: PrerenderedPath, markup: string): string {
  const landing = path === "/";
  const title = landing ? en.meta.landingTitle : `${headingOf(markup, path)} · Shelfdom`;
  const page: SeoPage = {
    title,
    description: landing ? en.meta.landingDescription : en.meta.pageDescriptions[path],
    canonical: `${origin}${path}`,
    ogType: "website",
    image: null,
    structured: landing ? landingJsonLd(origin) : [],
    summaryHtml: "",
  };
  return `<title>${escapeHtml(title)}</title>${headTags(page, origin)}`;
}

async function renderPath(path: string): Promise<string> {
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(new URL(path, origin)));
  if (context instanceof Response) throw new Error(`Pre-render of ${path} returned a redirect`);
  // A failed route (for example an unloadable lazy module) must fail the build, not ship its error page.
  if (context.errors) {
    throw new Error(
      `Pre-render of ${path} failed: ${Object.values(context.errors).map(String).join("; ")}`,
    );
  }
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToString(
    <AppProviders>
      {/* hydrate={false}: no inline hydration script, so the CSP stays script-strict. */}
      <StaticRouterProvider router={router} context={context} hydrate={false} />
    </AppProviders>,
  );
}

function headersFile(): string {
  const security = buildSecurityHeaders({
    appOrigin: origin,
    coversBaseUrl: process.env.COVERS_BASE_URL ?? null,
    sentryDsn: process.env.VITE_SENTRY_DSN ?? null,
  });
  const lines = ["/*", ...Object.entries(security).map(([name, value]) => `  ${name}: ${value}`)];
  lines.push("  Cache-Control: public, max-age=0, must-revalidate");
  lines.push(
    "",
    "/assets/*",
    "  ! Cache-Control",
    "  Cache-Control: public, max-age=31536000, immutable",
  );
  return `${lines.join("\n")}\n`;
}

/** §7.4: allow public pages; disallow the API, affiliate redirects and member routes. */
export function robotsTxt(): string {
  const disallow = ["/api/", "/go/", ...NOINDEX_PATHS].map((path) => `Disallow: ${path}`);
  return ["User-agent: *", "Allow: /", ...disallow, "", `Sitemap: ${origin}/sitemap.xml`, ""].join(
    "\n",
  );
}

/**
 * §5.9 precache list: pre-rendered pages, `/offline`, the shell's own assets
 * (entry script, module preloads, CSS, preloaded fonts) and the install icons.
 */
export function precacheList(template: string): string[] {
  const assets = [...template.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? "");
  return [
    ...PRERENDERED_PATHS,
    "/offline",
    ...new Set(assets),
    "/manifest.webmanifest",
    "/theme-init.js",
    "/favicon.svg",
    "/icons/icon-192.png",
    "/icons/icon-512.png",
  ];
}

/** Prepend the precache list to the built service worker (a new list makes a new worker). */
function writePrecache(template: string): void {
  const swPath = `${clientDir}sw.js`;
  const source = readFileSync(swPath, "utf8");
  if (source.startsWith("self.__SHELFDOM_PRECACHE__")) {
    throw new Error("dist/client/sw.js already has a precache list (was it already processed?)");
  }
  const list = precacheList(template);
  writeFileSync(swPath, `self.__SHELFDOM_PRECACHE__=${JSON.stringify(list)};\n${source}`);
  console.log(`wrote ${list.length} precache entries into dist/client/sw.js`);
}

async function main(): Promise<void> {
  const templatePath = `${clientDir}index.html`;
  const template = readFileSync(templatePath, "utf8");
  if (!template.includes('<div id="root"></div>')) {
    throw new Error(
      "dist/client/index.html is missing the empty #root (was it already pre-rendered?)",
    );
  }
  for (const path of PRERENDERED_PATHS) {
    const markup = await renderPath(path);
    const html = template
      .replace(/<title>[^<]*<\/title>/, pageHead(path, markup))
      .replace(
        '<div id="root"></div>',
        `<div id="root" data-prerendered="${path}">${markup}</div>`,
      );
    // Static assets serve /terms from terms.html without a redirect (auto-trailing-slash).
    const file = path === "/" ? "index.html" : `${path.slice(1)}.html`;
    writeFileSync(`${clientDir}${file}`, html);
    console.log(`prerendered ${path} -> dist/client/${file}`);
  }
  writePrecache(template);
  writeFileSync(`${clientDir}_headers`, headersFile());
  console.log("wrote dist/client/_headers");
  writeFileSync(`${clientDir}robots.txt`, robotsTxt());
  console.log("wrote dist/client/robots.txt");
}

await main();
