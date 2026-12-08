/**
 * WCAG 2.1 contrast maths and the token pairs SPEC.md §5.2.1 requires.
 * Used by `scripts/check-contrast.ts` (CI) and its unit test.
 */

export type ThemeName = "light" | "dark";
export type TokenMap = Record<string, string>;

export interface ContrastPair {
  foreground: string;
  background: string;
  /** 4.5 for text, 3.0 for non-text (control boundaries, focus). */
  minimum: number;
}

const text = (foreground: string, ...backgrounds: string[]): ContrastPair[] =>
  backgrounds.map((background) => ({ foreground, background, minimum: 4.5 }));
const nonText = (foreground: string, ...backgrounds: string[]): ContrastPair[] =>
  backgrounds.map((background) => ({ foreground, background, minimum: 3 }));

/** The "Verified contrast" table of §5.2.1, for both themes. */
export const REQUIRED_PAIRS: ContrastPair[] = [
  ...text("ink", "bg", "surface", "surface-2"),
  ...text("ink-muted", "bg", "surface", "surface-2"),
  ...text("ink-subtle", "bg", "surface"),
  ...text("on-primary", "primary", "primary-hover"),
  ...text("on-accent", "accent"),
  ...text("link", "bg", "surface"),
  ...text("gold", "surface"),
  ...nonText("border-strong", "bg", "surface"),
  ...nonText("focus", "bg", "surface"),
  ...text("success", "surface"),
  ...text("warning", "surface"),
  ...text("danger", "surface"),
  ...text("info", "surface"),
];

export function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) throw new Error(`Not a 6-digit hex colour: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function readBlock(css: string, selector: RegExp): string {
  const match = selector.exec(css);
  if (!match) throw new Error(`Block not found: ${selector}`);
  const start = match.index + match[0].length;
  let depth = 1;
  for (let i = start; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") depth--;
    if (depth === 0) return css.slice(start, i);
  }
  throw new Error(`Unterminated block: ${selector}`);
}

function readColours(block: string): TokenMap {
  const tokens: TokenMap = {};
  for (const match of block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    const [, name, value] = match;
    if (name && value) tokens[name] = value;
  }
  return tokens;
}

/** Light tokens come from `@theme`, dark overrides from `[data-theme="dark"]`. */
export function parseTokens(css: string): Record<ThemeName, TokenMap> {
  const light = readColours(readBlock(css, /@theme\s*\{/));
  const dark = { ...light, ...readColours(readBlock(css, /\[data-theme="dark"\]\s*\{/)) };
  return { light, dark };
}

export interface ContrastResult extends ContrastPair {
  theme: ThemeName;
  ratio: number;
  pass: boolean;
}

export function checkContrast(tokens: Record<ThemeName, TokenMap>): ContrastResult[] {
  const results: ContrastResult[] = [];
  for (const theme of ["light", "dark"] as const) {
    for (const pair of REQUIRED_PAIRS) {
      const fg = tokens[theme][pair.foreground];
      const bg = tokens[theme][pair.background];
      if (!fg || !bg) {
        throw new Error(`Missing token for ${theme}: ${pair.foreground} on ${pair.background}`);
      }
      const ratio = contrastRatio(fg, bg);
      results.push({ ...pair, theme, ratio, pass: ratio >= pair.minimum });
    }
  }
  return results;
}
