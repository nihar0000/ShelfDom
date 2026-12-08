/**
 * Fails CI when any §5.2.1 token pair drops below its WCAG AA target (A11Y-01).
 * Usage: pnpm check:contrast
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkContrast, parseTokens } from "./contrast.ts";

const css = readFileSync(
  fileURLToPath(new URL("../src/web/styles/tokens.css", import.meta.url)),
  "utf8",
);
const results = checkContrast(parseTokens(css));
const failures = results.filter((result) => !result.pass);

for (const result of results) {
  const mark = result.pass ? "pass" : "FAIL";
  console.log(
    `${mark}  ${result.theme.padEnd(5)}  ${result.foreground} on ${result.background}: ${result.ratio.toFixed(2)} (min ${result.minimum})`,
  );
}

if (failures.length > 0) {
  console.error(`\n${failures.length} contrast pair(s) below target.`);
  process.exit(1);
}
console.log(`\nAll ${results.length} contrast pairs meet their targets.`);
