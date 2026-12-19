/**
 * Test double for `cloudflare:workers` when the integration suite runs under
 * Node for coverage: `env` with a Node SQLite D1, fixed-window rate limiters
 * matching wrangler.jsonc, the wrangler vars (`testBindings`) and test secrets.
 */
import { readD1Migrations } from "@cloudflare/vitest-plugin";
import worker from "../../src/worker/index.ts";
import { testBindings } from "../fixtures/env.ts";
import { createNodeD1 } from "./d1.ts";

function fixedWindowLimiter(limit: number, periodMs = 60_000): RateLimit {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    async limit({ key }) {
      const now = Date.now();
      const current = windows.get(key);
      if (!current || now - current.start >= periodMs) {
        windows.set(key, { start: now, count: 1 });
        return { success: true };
      }
      current.count += 1;
      return { success: current.count <= limit };
    },
  };
}

export const env = {
  ...testBindings({
    // Same limits as the RL_* bindings in wrangler.jsonc.
    RL_AUTH: fixedWindowLimiter(5),
    RL_READ: fixedWindowLimiter(120),
    RL_WRITE: fixedWindowLimiter(30),
    RL_MESSAGE: fixedWindowLimiter(20),
    RL_SCAN: fixedWindowLimiter(3),
    GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "test-google-secret",
    RESEND_API_KEY: "re_test_key",
    TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
    LOG_HASH_SALT: "test-log-hash-salt",
    GEMINI_API_KEY: "test-gemini-key",
    UNSUBSCRIBE_SIGNING_KEY: "test-unsubscribe-signing-key",
  }),
  DB: createNodeD1(),
  TEST_MIGRATIONS: await readD1Migrations("./migrations"),
};

export const exports = {
  default: {
    fetch: (request: Request) =>
      worker.fetch(request, env, {
        waitUntil: () => {},
        passThroughOnException: () => {},
        props: {},
      } as unknown as ExecutionContext),
  },
};
