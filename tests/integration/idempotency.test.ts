/**
 * Idempotency keys (SPEC.md §4.6). M2 has no "Idem" routes yet, so the
 * middleware is mounted on a test route behind the real session pipeline.
 */
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/shared/dates.ts";
import type { AppEnv } from "../../src/worker/env.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { errorHandler } from "../../src/worker/middleware/error-handler.ts";
import { idempotency } from "../../src/worker/middleware/idempotency.ts";
import { configLoader, requestContext } from "../../src/worker/middleware/request-context.ts";
import { requireRole } from "../../src/worker/middleware/require-role.ts";
import { session } from "../../src/worker/middleware/session.ts";
import { ORIGIN, seedUser, sessionFor, testClock } from "./helpers.ts";

const clock = testClock();
let handled = 0;
const app = new Hono<AppEnv>()
  .use(requestContext({ clock: () => clock.now, logger: createLogger({}, { sink: () => {} }) }))
  .use(configLoader())
  .use(session())
  .post("/thing", requireRole("member"), idempotency(), (c) => {
    handled += 1;
    return c.json({ handled }, 201);
  })
  .post("/other", requireRole("member"), idempotency(), (c) => c.json({ other: true }));
app.onError(errorHandler);

async function post(path: string, cookie: string, key?: string) {
  const headers: Record<string, string> = { Cookie: cookie, Origin: ORIGIN };
  if (key) headers["Idempotency-Key"] = key;
  const ctx = createExecutionContext();
  const res = await app.fetch(
    new Request(`${ORIGIN}${path}`, { method: "POST", headers }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

describe("§4.6 Idempotency-Key", () => {
  it("§4.6 a repeat returns the stored response with Idempotent-Replay: true", async () => {
    const cookie = await sessionFor(await seedUser("member"));
    const key = crypto.randomUUID();
    const first = await post("/thing", cookie, key);
    expect(first.status).toBe(201);
    const body = await first.json();
    const replay = await post("/thing", cookie, key);
    expect(replay.status).toBe(201);
    expect(replay.headers.get("Idempotent-Replay")).toBe("true");
    expect(await replay.json()).toEqual(body);
    expect(handled).toBe((body as { handled: number }).handled);
  });

  it("§4.6 the key is required and must be a UUID v4", async () => {
    const cookie = await sessionFor(await seedUser("member"));
    expect((await post("/thing", cookie)).status).toBe(400);
    expect((await post("/thing", cookie, "not-a-uuid")).status).toBe(400);
  });

  it("§4.6 reusing a key on another route returns 422 IDEMPOTENCY_KEY_REUSED", async () => {
    const cookie = await sessionFor(await seedUser("member"));
    const key = crypto.randomUUID();
    await post("/thing", cookie, key);
    const res = await post("/other", cookie, key);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "IDEMPOTENCY_KEY_REUSED",
    );
  });

  it("§4.6 keys are per member and expire after 24 hours", async () => {
    const key = crypto.randomUUID();
    const a = await sessionFor(await seedUser("member"));
    const b = await sessionFor(await seedUser("member"));
    await post("/thing", a, key);
    expect((await post("/thing", b, key)).headers.get("Idempotent-Replay")).toBeNull();
    clock.advance(DAY_MS);
    expect((await post("/thing", a, key)).headers.get("Idempotent-Replay")).toBeNull();
  });
});
