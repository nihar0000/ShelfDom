/**
 * Licence check (SPEC.md §3.8 rule 9, §8.5 quality job): every production
 * dependency must be on the §6.12 allowlist: MIT, ISC, BSD-2/3, Apache-2.0,
 * OFL-1.1, 0BSD, CC0-1.0.
 * Usage: pnpm check:licences
 */
import { execSync } from "node:child_process";

const ALLOWED = new Set([
  "MIT",
  "Apache-2.0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "OFL-1.1",
  "CC0-1.0",
]);

interface LicenceEntry {
  name: string;
  versions?: string[];
}

/** SPDX expressions such as "(MIT OR Apache-2.0)" pass when any option is allowed. */
export function isAllowed(expression: string): boolean {
  const options = expression.replace(/[()]/g, "").split(/\s+OR\s+/i);
  return options.some((option) =>
    option.split(/\s+AND\s+/i).every((part) => ALLOWED.has(part.trim())),
  );
}

const raw = execSync("pnpm licenses list --prod --json", { encoding: "utf8" });
const byLicence = JSON.parse(raw) as Record<string, LicenceEntry[]>;

const failures: string[] = [];
for (const [licence, packages] of Object.entries(byLicence)) {
  const ok = isAllowed(licence);
  console.log(`${ok ? "pass" : "FAIL"}  ${licence}: ${packages.length} package(s)`);
  if (!ok) failures.push(...packages.map((entry) => `${entry.name} (${licence})`));
}

if (failures.length > 0) {
  console.error(`\nDisallowed licences:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("\nAll production dependency licences are allowed.");
