import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../../src/worker/env.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { csrfProtection } from "../../src/worker/middleware/csrf.ts";
import { errorHandler } from "../../src/worker/middleware/error-handler.ts";
import { configLoader, requestContext } from "../../src/worker/middleware/request-context.ts";
import { testBindings } from "../fixtures/env.ts";

const ORIGIN = "http://localhost:5173";

function csrfApp() {
  const app = new Hono<AppEnv>();
  app.use(requestContext({ logger: createLogger({}, { sink: () => {} }) }));
  app.use(configLoader());
  app.use(csrfProtection());
  app.post("/x", (c) => c.body(null, 204));
  app.onError(errorHandler);
  return app;
}

const post = (headers: Record<string, string>, body?: BodyInit) =>
  csrfApp().request(
    "/x",
    {
      method: "POST",
      headers: { Origin: ORIGIN, ...headers },
      ...(body === undefined ? {} : { body }),
    },
    testBindings(),
  );

describe("§4.6 CSRF and body type", () => {
  it("§4.6 a bodiless POST passes even when the runtime gives it an empty body stream", async () => {
    // The Vite dev proxy does this for logout: empty stream, Content-Length 0, no Content-Type.
    expect((await post({ "Content-Length": "0" }, new Uint8Array(0))).status).toBe(204);
    expect((await post({})).status).toBe(204);
  });

  it("§4.6 a JSON body passes", async () => {
    expect((await post({ "Content-Type": "application/json" }, "{}")).status).toBe(204);
  });

  it("§4.6 a non-JSON body returns 415", async () => {
    expect((await post({ "Content-Type": "text/plain", "Content-Length": "1" }, "x")).status).toBe(
      415,
    );
    expect((await post({ "Content-Length": "1" }, new Uint8Array([1]))).status).toBe(415);
  });

  it("§4.6 a missing or foreign Origin returns 403", async () => {
    expect((await post({ Origin: "https://evil.example" })).status).toBe(403);
  });
});
