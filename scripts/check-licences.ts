/**
 * Licence check (SPEC.md §3.8 rule 9, §8.5 quality job): every production
 * dependency must be on the §6.12 allowlist: MIT, ISC, BSD-2/3, Apache-2.0,
 * OFL-1.1, 0BSD, CC0-1.0.
 * Usage: pnpm check:licences
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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

/** A node of `pnpm list --prod --depth Infinity --json`. */
export interface ListedPackage {
  path: string;
  dependencies?: Record<string, ListedPackage>;
}

export interface Manifest {
  name: string;
  license?: string | { type: string };
  licenses?: { type: string }[];
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

/** SPDX expressions such as "(MIT OR Apache-2.0)" pass when any option is allowed. */
export function isAllowed(expression: string): boolean {
  const options = expression.replace(/[()]/g, "").split(/\s+OR\s+/i);
  return options.some((option) =>
    option.split(/\s+AND\s+/i).every((part) => ALLOWED.has(part.trim())),
  );
}

export function licenceOf(manifest: Manifest): string {
  const { license, licenses } = manifest;
  if (typeof license === "string") return license;
  if (license) return license.type;
  return licenses?.map((entry) => entry.type).join(" OR ") || "UNKNOWN";
}

/**
 * Every package production code can load. pnpm links an optional peer (Sentry's
 * `vite` and `wrangler`) whenever the project installs it, even as a dev tool, so
 * those links are skipped: a peer that really is a production dependency is still
 * reached through that dependency's own entry.
 */
export function productionPackages(
  roots: Record<string, ListedPackage>,
  readManifest: (path: string) => Manifest,
): Map<string, Manifest> {
  const found = new Map<string, Manifest>();
  const visit = (deps: Record<string, ListedPackage> | undefined, parent?: Manifest) => {
    for (const [name, pkg] of Object.entries(deps ?? {})) {
      if (parent?.peerDependenciesMeta?.[name]?.optional) continue;
      if (found.has(pkg.path)) continue;
      const manifest = readManifest(pkg.path);
      found.set(pkg.path, manifest);
      visit(pkg.dependencies, manifest);
    }
  };
  visit(roots);
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const raw = execSync("pnpm list --prod --depth Infinity --json", {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const [project] = JSON.parse(raw) as [{ dependencies?: Record<string, ListedPackage> }];
  const packages = productionPackages(
    project.dependencies ?? {},
    (path) => JSON.parse(readFileSync(join(path, "package.json"), "utf8")) as Manifest,
  );

  const byLicence = new Map<string, Set<string>>();
  for (const manifest of packages.values()) {
    const licence = licenceOf(manifest);
    byLicence.set(licence, (byLicence.get(licence) ?? new Set()).add(manifest.name));
  }

  const failures: string[] = [];
  for (const [licence, names] of byLicence) {
    const ok = isAllowed(licence);
    console.log(`${ok ? "pass" : "FAIL"}  ${licence}: ${names.size} package(s)`);
    if (!ok) failures.push(...[...names].map((name) => `${name} (${licence})`));
  }

  if (failures.length > 0) {
    console.error(`\nDisallowed licences:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log("\nAll production dependency licences are allowed.");
}
