/**
 * Worker entry point (SPEC.md §3.7): HTTP, the `shelfdom-jobs` queue consumer
 * and cron triggers.
 */
import { createApp } from "./app.ts";
import { handleScheduled } from "./cron/index.ts";
import type { Bindings } from "./env.ts";
import { handleQueue } from "./jobs/consumer.ts";

const app = createApp();

export default {
  fetch: app.fetch,
  queue: (batch, env) => handleQueue(batch, env),
  scheduled: (controller, env) => handleScheduled(controller, env),
} satisfies ExportedHandler<Bindings>;
