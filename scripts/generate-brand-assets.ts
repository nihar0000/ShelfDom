/**
 * Generates the brand files in `public/` (SPEC.md §5.3, §5.9): favicon.svg, PWA
 * icons (192, 512, maskable 512, Apple touch 180) and the 1200x630 Open Graph
 * image. Rendered with Playwright's Chromium so the Almendra wordmark uses the
 * real self-hosted font. Run after changing the logo: `pnpm assets:brand`.
 * Outputs are committed; the build doesn't regenerate them.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = new URL("../", import.meta.url);
const out = (path: string): string => fileURLToPath(new URL(`public/${path}`, root));

const OXBLOOD = "#7B1E2B";
const SURFACE = "#FFFBF2";
const GOLD = "#B8892B";
// Candlelight (dark, the default theme) for the Open Graph card.
const NIGHT = "#0B0907";
const NIGHT_SURFACE = "#16120E";
const CREAM = "#F3EFE7";
const CREAM_MUTED = "#CFC6B6";
const CANDLE = "#E0A64B";
const GOLD_DECO_DARK = "#C9953E";

const SPINES = "M4 29V7h2.5v2.5h2V7H11v22ZM12.5 29V3H15v2.5h2V3h2.5v26ZM21 29V7h2.5v2.5h2V7H28v22Z";
const BANDS =
  "M4 14h7v1.4H4ZM4 24h7v1.4H4ZM12.5 11h7v1.4h-7ZM12.5 24h7v1.4h-7ZM21 14h7v1.4h-7ZM21 24h7v1.4h-7Z";

/** The keep mark on a rounded oxblood tile; `inset` shrinks it for maskable icons. */
function iconSvg(size: number, { inset = 0.16, rounded = true } = {}): string {
  const pad = size * inset;
  const scale = (size - pad * 2) / 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${rounded ? size * 0.2 : 0}" fill="${OXBLOOD}"/>
  <g transform="translate(${pad} ${pad}) scale(${scale})">
    <path fill="${SURFACE}" d="${SPINES}"/>
    <path fill="${GOLD}" d="${BANDS}"/>
  </g>
</svg>`;
}

function fontFace(family: string, file: string, weight: number): string {
  const data = readFileSync(
    fileURLToPath(new URL(`node_modules/@fontsource/${file}`, root)),
  ).toString("base64");
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");}`;
}

function ogHtml(): string {
  const fonts = [
    fontFace("Almendra", "almendra/files/almendra-latin-700-normal.woff2", 700),
    fontFace("Inter", "inter/files/inter-latin-500-normal.woff2", 500),
  ].join("");
  return `<!doctype html><html><head><style>${fonts}
  *{margin:0;box-sizing:border-box}
  body{width:1200px;height:630px;background:${NIGHT};display:flex;align-items:center;justify-content:center;font-family:Inter}
  .frame{width:1120px;height:550px;border:2px solid ${GOLD_DECO_DARK};outline:1px solid ${GOLD_DECO_DARK};outline-offset:-14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;background:${NIGHT_SURFACE}}
  .mark{width:150px;height:150px}
  h1{font-family:Almendra;font-weight:700;font-size:120px;color:${CREAM}}
  p{font-size:38px;color:${CREAM_MUTED}}
  .rule{width:420px;height:2px;background:linear-gradient(to right,transparent,${GOLD_DECO_DARK},transparent)}
  </style></head><body><div class="frame">
  <svg class="mark" viewBox="0 0 32 32"><path fill="${CANDLE}" d="${SPINES}"/><path fill="${GOLD_DECO_DARK}" d="${BANDS}"/></svg>
  <h1>Shelfdom</h1><div class="rule"></div><p>Scan your shelf. Trade books nearby.</p>
  </div></body></html>`;
}

async function main(): Promise<void> {
  writeFileSync(
    out("favicon.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${OXBLOOD}"/><g transform="translate(3 3) scale(0.8125)"><path fill="${SURFACE}" d="${SPINES}"/><path fill="${GOLD}" d="${BANDS}"/></g></svg>\n`,
  );

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const icons: Array<[string, number, { inset?: number; rounded?: boolean }]> = [
      ["icons/icon-192.png", 192, {}],
      ["icons/icon-512.png", 512, {}],
      // Maskable icons keep the mark inside the 80% safe zone on a full-bleed tile.
      ["icons/maskable-512.png", 512, { inset: 0.24, rounded: false }],
      ["icons/apple-touch-icon.png", 180, { inset: 0.18, rounded: false }],
    ];
    for (const [path, size, options] of icons) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<html><body style="margin:0">${iconSvg(size, options)}</body></html>`);
      await page.screenshot({
        path: out(path),
        omitBackground: true,
        clip: { x: 0, y: 0, width: size, height: size },
      });
      console.log(`wrote public/${path}`);
    }
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.setContent(ogHtml());
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: out("og/default.png"),
      clip: { x: 0, y: 0, width: 1200, height: 630 },
    });
    console.log("wrote public/og/default.png");
  } finally {
    await browser.close();
  }
}

await main();
