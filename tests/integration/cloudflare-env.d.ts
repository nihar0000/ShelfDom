// Types for the `cloudflare:workers` module in integration tests: `env` carries
// the Worker bindings and `exports.default` is the Worker's fetch handler.
import type { Bindings } from "../../src/worker/env.ts";

declare global {
  namespace Cloudflare {
    interface Env extends Bindings {
      TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
    }
    interface GlobalProps {
      mainModule: typeof import("../../src/worker/index.ts");
    }
  }
}
