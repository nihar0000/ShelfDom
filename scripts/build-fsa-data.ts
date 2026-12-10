/**
 * Builds `src/shared/geo/fsa-data.json` from the GeoNames Canadian postal file
 * (SPEC.md §4.10). GeoNames publishes FSA-level rows for Canada under
 * CC BY 4.0: https://download.geonames.org/export/zip/CA.zip
 *
 * Usage: pnpm fsa:build <path to CA.txt>
 * Re-run when GeoNames updates, then commit the JSON.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FSA = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]$/;

export interface FsaEntry {
  /** GeoNames place name, for example "Scarborough (Malvern / Rouge River)". */
  p: string;
  /** Province or territory code, for example "ON". */
  pr: string;
  lat: number;
  lng: number;
}

/** Parse the tab-separated GeoNames file into the bundled dataset shape. */
export function parseGeoNames(text: string): Record<string, FsaEntry> {
  const out: Record<string, FsaEntry> = {};
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split("\t");
    const [country, code, place, , provinceCode] = cols;
    const lat = Number(cols[9]);
    const lng = Number(cols[10]);
    if (country !== "CA" || !code || !FSA.test(code) || !place || !provinceCode) continue;
    // Canada Post's "Reserved" rows (for example H0H, Santa Claus at the North Pole) aren't real areas.
    if (/^reserved\b/i.test(place.trim())) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out[code] = {
      p: place.trim(),
      pr: provinceCode.trim(),
      lat: Math.round(lat * 10_000) / 10_000,
      lng: Math.round(lng * 10_000) / 10_000,
    };
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function main(): void {
  const input = process.argv[2];
  if (!input) {
    console.error("Usage: pnpm fsa:build <path to GeoNames CA.txt>");
    process.exit(1);
  }
  const data = parseGeoNames(readFileSync(input, "utf8"));
  const count = Object.keys(data).length;
  if (count < 1_500) {
    console.error(`Only ${count} FSAs parsed; expected about 1,650. Is this the CA.txt file?`);
    process.exit(1);
  }
  const outPath = fileURLToPath(new URL("../src/shared/geo/fsa-data.json", import.meta.url));
  writeFileSync(outPath, `${JSON.stringify(data)}\n`);
  console.log(`Wrote ${count} FSAs to src/shared/geo/fsa-data.json`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
