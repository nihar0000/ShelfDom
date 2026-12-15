/**
 * Outbound HTTP to catalogue services (SPEC.md §4.9, FR-CAT-06, FR-CAT-09).
 * - Timeouts with `AbortSignal.timeout`.
 * - Identified `User-Agent` for Open Library and Wikipedia.
 * - GET responses cached at the edge for 24 h with the Cache API.
 * - At most 3 requests per second per host from one isolate.
 * - A per-invocation subrequest budget, so a queue batch never crosses the
 *   Workers Free cap of 50 subrequests (§3.8 rule 4).
 */
import type { z } from "zod";

export const UPSTREAM_CACHE_TTL_SECONDS = 86_400;
const MIN_GAP_MS = 340; // ≈ 3 requests per second per host

export class UpstreamError extends Error {
  readonly status: number | null;
  constructor(service: string, status: number | null) {
    super(status === null ? `${service} unreachable` : `${service} returned ${status}`);
    this.name = "UpstreamError";
    this.status = status;
  }
}

/** Counts subrequests (fetches and Cache API calls) made by one invocation. */
export class SubrequestBudget {
  private used = 0;
  constructor(readonly limit: number) {}
  get remaining(): number {
    return this.limit - this.used;
  }
  spend(count = 1): void {
    this.used += count;
  }
}

const nextSlotByHost = new Map<string, number>();

/** Wait until this host's next free slot (wall-clock only; costs no CPU time). */
async function pace(host: string): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlotByHost.get(host) ?? 0);
  nextSlotByHost.set(host, slot + MIN_GAP_MS);
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

export interface GetJsonOptions {
  service: string;
  timeoutMs: number;
  userAgent?: string;
  /** Edge-cache successful responses for this many seconds (default 24 h; 0 disables). */
  cacheTtlSeconds?: number;
  budget?: SubrequestBudget;
}

function edgeCache(): Cache | null {
  return typeof caches === "undefined" ? null : caches.default;
}

/**
 * GET a JSON resource and validate it. Returns `null` on 404; throws
 * `UpstreamError` on other failures, timeouts and invalid payloads.
 */
export async function getJson<T extends z.ZodType>(
  url: string,
  schema: T,
  options: GetJsonOptions,
): Promise<z.infer<T> | null> {
  const ttl = options.cacheTtlSeconds ?? UPSTREAM_CACHE_TTL_SECONDS;
  const cache = ttl > 0 ? edgeCache() : null;
  const cacheKey = new Request(url, { method: "GET" });

  let response: Response | undefined;
  if (cache) {
    options.budget?.spend();
    response = await cache.match(cacheKey);
  }
  if (!response) {
    await pace(new URL(url).host);
    options.budget?.spend();
    try {
      response = await fetch(url, {
        headers: {
          Accept: "application/json",
          ...(options.userAgent ? { "User-Agent": options.userAgent } : {}),
        },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch {
      throw new UpstreamError(options.service, null);
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new UpstreamError(options.service, response.status);
    if (cache) {
      const body = await response.clone().arrayBuffer();
      options.budget?.spend();
      await cache.put(
        cacheKey,
        new Response(body, {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${ttl}`,
          },
        }),
      );
    }
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new UpstreamError(options.service, response.status);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new UpstreamError(options.service, response.status);
  return parsed.data;
}

/** `Shelfdom/1.0 (+https://<APP_DOMAIN>; <OPEN_LIBRARY_CONTACT_EMAIL>)` (FR-CAT-09). */
export function catalogueUserAgent(config: {
  APP_DOMAIN: string;
  OPEN_LIBRARY_CONTACT_EMAIL: string;
}): string {
  return `Shelfdom/1.0 (+https://${config.APP_DOMAIN}; ${config.OPEN_LIBRARY_CONTACT_EMAIL})`;
}
