/**
 * Bundle budgets (SPEC.md PERF-03, §8.5 build job), checked on `dist/` after
 * `pnpm build`:
 * - initial JS (entry chunk + its static imports) <= 170 KB gzipped
 * - every other JS chunk (route chunks) <= 60 KB gzipped
 * - CSS <= 35 KB gzipped
 * - at most 2 preloaded font files
 * - Worker bundle < 3 MiB gzipped (Workers Free plan limit)
 * Total font bytes per page are measured in the E2E smoke test.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const KB = 1024;
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const client = join(dist, "client");
const worker = join(dist, "shelfdom");

const BUDGETS = {
  initialJs: 170 * KB,
  routeChunk: 60 * KB,
  css: 35 * KB,
  preloadedFonts: 2,
  worker: 3 * KB * KB,
};

const gz = (path: string): number => gzipSync(readFileSync(path), { level: 9 }).length;
const kb = (bytes: number): string => `${(bytes / KB).toFixed(1)} KB`;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const failures: string[] = [];
const report = (label: string, actual: number, budget: number, format = kb): void => {
  const ok = actual <= budget;
  console.log(`${ok ? "pass" : "FAIL"}  ${label}: ${format(actual)} (budget ${format(budget)})`);
  if (!ok) failures.push(label);
};

const html = readFileSync(join(client, "index.html"), "utf8");
const assetDir = join(client, "assets");
const jsFiles = readdirSync(assetDir).filter((name) => name.endsWith(".js"));

// Initial JS: the module script in index.html plus everything it imports statically.
const entry = /<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
if (!entry) throw new Error("No entry module found in dist/client/index.html");
const initial = new Set<string>();
const queue = [entry];
while (queue.length > 0) {
  const file = queue.pop();
  if (!file || initial.has(file)) continue;
  initial.add(file);
  const source = readFileSync(join(assetDir, file), "utf8");
  for (const match of source.matchAll(
    /(?:^|[;\s])import\s*(?:[^"'()]*?from\s*)?["']\.\/([^"']+\.js)["']/g,
  )) {
    if (match[1]) queue.push(match[1]);
  }
}
report(
  `initial JS (${[...initial].join(", ")})`,
  [...initial].reduce((sum, file) => sum + gz(join(assetDir, file)), 0),
  BUDGETS.initialJs,
);

for (const file of jsFiles.filter((name) => !initial.has(name))) {
  report(`route chunk ${file}`, gz(join(assetDir, file)), BUDGETS.routeChunk);
}

const cssBytes = readdirSync(assetDir)
  .filter((name) => name.endsWith(".css"))
  .reduce((sum, name) => sum + gz(join(assetDir, name)), 0);
report("CSS", cssBytes, BUDGETS.css);

const preloads = [...html.matchAll(/<link rel="preload"[^>]*as="font"/g)].length;
report("preloaded fonts", preloads, BUDGETS.preloadedFonts, String);

const workerBytes = walk(worker)
  .filter((path) => path.endsWith(".js"))
  .reduce((sum, path) => sum + gz(path), 0);
report("Worker bundle (gzip)", workerBytes, BUDGETS.worker);

if (failures.length > 0) {
  console.error(`\n${failures.length} budget(s) exceeded.`);
  process.exit(1);
}
console.log("\nAll bundle budgets met.");
