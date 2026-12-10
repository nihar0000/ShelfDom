/**
 * Build-time pre-rendering (SPEC.md §7.1, M1 scope): renders the landing page
 * into `dist/client/index.html` with its SEO head tags (§7.4), writes
 * `dist/client/_headers` from the same function the Worker uses (§6.5) plus the
 * caching policy for static files (§7.2), and writes `robots.txt` (§7.4; the
 * Sitemap line arrives with the sitemaps in M6, changelog 1.0.1).
 * Run after `vite build`: `tsx --tsconfig tsconfig.node.json scripts/prerender.tsx`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { AppProviders } from "../src/web/app.tsx";
import { en } from "../src/web/i18n/en.ts";
import { NOINDEX_PATHS, PRERENDERED_PATHS, routes } from "../src/web/router.tsx";
import { buildSecurityHeaders } from "../src/worker/middleware/security-headers.ts";

const clientDir = fileURLToPath(new URL("../dist/client/", import.meta.url));
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Default to the domain of the Worker environment just built (vite build --mode staging
// selects env.staging), so headers and canonical URLs match where the build deploys.
const builtWorkerConfig = fileURLToPath(new URL("../dist/shelfdom/wrangler.json", import.meta.url));
const builtDomain = existsSync(builtWorkerConfig)
  ? (JSON.parse(readFileSync(builtWorkerConfig, "utf8")) as { vars?: { APP_DOMAIN?: string } }).vars
      ?.APP_DOMAIN
  : undefined;
const appDomain = process.env.PRERENDER_APP_DOMAIN ?? builtDomain ?? "localhost:5173";
const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(appDomain) ? "http" : "https";
const origin = `${scheme}://${appDomain}`;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON for a <script type="application/ld+json"> block; `<` can't close the tag. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\u003c");
}

function landingHead(): string {
  const title = en.meta.landingTitle;
  const description = en.meta.landingDescription;
  const url = `${origin}/`;
  const image = `${origin}/og/default.png`;
  const structured = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Shelfdom",
      url,
      logo: `${origin}/icons/icon-512.png`,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Shelfdom",
      url,
      potentialAction: {
        "@type": "SearchAction",
        target: `${origin}/explore?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  ];
  const meta: Array<[string, string, string]> = [
    ["name", "description", description],
    ["property", "og:title", title],
    ["property", "og:description", description],
    ["property", "og:url", url],
    ["property", "og:type", "website"],
    ["property", "og:image", image],
    ["property", "og:image:width", "1200"],
    ["property", "og:image:height", "630"],
    ["property", "og:site_name", "Shelfdom"],
    ["property", "og:locale", "en_CA"],
    ["name", "twitter:card", "summary_large_image"],
  ];
  return [
    `<title>${escapeHtml(title)}</title>`,
    ...meta.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`),
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    ...structured.map((item) => `<script type="application/ld+json">${jsonLd(item)}</script>`),
  ].join("\n    ");
}

async function renderPath(path: string): Promise<string> {
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(new URL(path, origin)));
  if (context instanceof Response) throw new Error(`Pre-render of ${path} returned a redirect`);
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
  return ["User-agent: *", "Allow: /", ...disallow, ""].join("\n");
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
      .replace(/<title>[^<]*<\/title>/, landingHead())
      .replace(
        '<div id="root"></div>',
        `<div id="root" data-prerendered="${path}">${markup}</div>`,
      );
    writeFileSync(templatePath, html);
    console.log(`prerendered ${path} -> dist/client/index.html`);
  }
  writeFileSync(`${clientDir}_headers`, headersFile());
  console.log("wrote dist/client/_headers");
  writeFileSync(`${clientDir}robots.txt`, robotsTxt());
  console.log("wrote dist/client/robots.txt");
}

await main();
