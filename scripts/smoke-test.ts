/**
 * Post-deploy smoke tests (SPEC.md §8.6): `/api/health` is 200, `/` is 200 with
 * every §6.5 header, and `/api/v1/config` matches its schema. Exits non-zero on
 * any failure so `deploy.yml` rolls the release back.
 * Usage: `tsx --tsconfig tsconfig.node.json scripts/smoke-test.ts https://<APP_DOMAIN>`
 */
import { pathToFileURL } from "node:url";
import { publicConfigSchema } from "../src/shared/schemas/common.ts";
import { buildSecurityHeaders } from "../src/worker/middleware/security-headers.ts";

type Fetch = (url: string) => Promise<Response>;

/** The failures found against `origin` (empty when the release is healthy). */
export async function smokeTest(
  origin: string,
  fetchUrl: Fetch = (url) => fetch(url),
): Promise<string[]> {
  const failures: string[] = [];
  const check = async (path: string, inspect: (res: Response) => Promise<void> | void) => {
    try {
      const res = await fetchUrl(`${origin}${path}`);
      if (res.status !== 200) failures.push(`${path}: status ${res.status}`);
      else await inspect(res);
    } catch (error) {
      failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await check("/api/health", () => undefined);
  await check("/", (res) => {
    // Values are compared by name only for the CSP, whose hosts vary with configuration.
    for (const [name, value] of Object.entries(buildSecurityHeaders({ appOrigin: origin }))) {
      const actual = res.headers.get(name);
      if (actual === null) failures.push(`/: missing ${name}`);
      else if (name !== "Content-Security-Policy" && actual !== value) {
        failures.push(`/: ${name} is "${actual}"`);
      }
    }
  });
  await check("/api/v1/config", async (res) => {
    const parsed = publicConfigSchema.safeParse(await res.json());
    if (!parsed.success)
      failures.push(`/api/v1/config: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  });
  return failures;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const origin = process.argv[2]?.replace(/\/$/, "");
  if (!origin?.startsWith("https://")) {
    console.error("usage: smoke-test.ts https://<APP_DOMAIN>");
    process.exit(2);
  }
  const failures = await smokeTest(origin);
  for (const failure of failures) console.error(`FAIL ${failure}`);
  console.log(
    failures.length === 0
      ? `smoke tests passed for ${origin}`
      : `${failures.length} smoke test(s) failed`,
  );
  process.exit(failures.length === 0 ? 0 : 1);
}
