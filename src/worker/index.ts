/**
 * Worker entry point (SPEC.md §3.7). M1 serves HTTP only; the queue consumer
 * (M3) and cron handlers (M4/M5) are exported here when their jobs exist.
 */
import { createApp } from "./app.ts";
import type { Bindings } from "./env.ts";

const app = createApp();

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Bindings>;
