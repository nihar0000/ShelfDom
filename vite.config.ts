import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { unstable_readConfig } from "wrangler";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** `<package version>+<short git SHA>`; the SHA comes from CI or the local checkout. */
export function appVersion(): string {
  const pkg = JSON.parse(readFileSync(fromRoot("./package.json"), "utf8")) as { version: string };
  let sha = process.env.GITHUB_SHA?.slice(0, 7) ?? "";
  if (!sha) {
    try {
      sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim();
    } catch {
      sha = "local";
    }
  }
  return `${pkg.version}+${sha}`;
}

/**
 * Deployment facts for static pages (`src/web/lib/site.ts`), read from the
 * wrangler.jsonc environment being built so pages match the Worker's config.
 */
export function siteInfo(env: string | undefined) {
  const vars = unstable_readConfig({
    config: fromRoot("./wrangler.jsonc"),
    ...(env ? { env } : {}),
  }).vars as Record<string, string>;
  return {
    appDomain: vars.APP_DOMAIN,
    mailingAddress: vars.CONTACT_MAILING_ADDRESS,
    termsVersion: vars.LEGAL_TERMS_VERSION,
    privacyVersion: vars.LEGAL_PRIVACY_VERSION,
  };
}

/** Only Inter 400 and Almendra 400 are preloaded (§5.2.2, PERF-03: at most 2). */
const PRELOADED_FONTS = ["inter-latin-400-normal", "almendra-latin-400-normal"];

function preloadFonts(): Plugin {
  return {
    name: "shelfdom:preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return [];
        const files = Object.keys(ctx.bundle);
        return PRELOADED_FONTS.flatMap((font) => {
          const file = files.find((name) => name.includes(font) && name.endsWith(".woff2"));
          return file
            ? [
                {
                  tag: "link",
                  attrs: {
                    rel: "preload",
                    href: `/${file}`,
                    as: "font",
                    type: "font/woff2",
                    crossorigin: "",
                  },
                  injectTo: "head" as const,
                },
              ]
            : [];
        });
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  // `vite build --mode staging` builds for wrangler.jsonc env.staging (§3.6); the Cloudflare
  // plugin reads CLOUDFLARE_ENV from process.env.
  if (mode === "staging") process.env.CLOUDFLARE_ENV ??= "staging";
  return {
    root: fromRoot("./src/web"),
    publicDir: fromRoot("./public"),
    envDir: projectRoot,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion()),
      __SITE__: JSON.stringify(siteInfo(process.env.CLOUDFLARE_ENV)),
    },
    plugins: [
      react(),
      tailwindcss(),
      cloudflare({
        configPath: fromRoot("./wrangler.jsonc"),
        // Keep local D1 state in the project-root .wrangler/ (the Vite root is src/web),
        // the same place `wrangler d1 migrations apply --local` writes.
        persistState: { path: fromRoot("./.wrangler/state") },
      }),
      preloadFonts(),
    ],
    build: {
      // The Cloudflare plugin writes dist/client (assets) and dist/shelfdom (Worker).
      outDir: fromRoot("./dist"),
      emptyOutDir: true,
      // Client source maps are not published as static assets.
      sourcemap: false,
      assetsInlineLimit: 0,
    },
    environments: {
      client: {
        build: {
          rollupOptions: {
            // The service worker must live at the root as /sw.js (scope "/", FR-NOTIF-02).
            input: { index: fromRoot("./src/web/index.html"), sw: fromRoot("./src/web/sw.ts") },
            output: {
              entryFileNames: (chunk) =>
                chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js",
            },
          },
        },
      },
      // Worker source maps are uploaded with the deploy (wrangler `upload_source_maps`).
      shelfdom: { build: { sourcemap: true } },
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
  };
});
