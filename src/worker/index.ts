/**
 * Worker entry point (SPEC.md §3.7): HTTP, the `shelfdom-jobs` queue consumer
 * and cron triggers. With `SENTRY_DSN` set, every handler runs inside Sentry
 * (§7.5); without it the handlers run bare, so no SDK work touches the CPU budget.
 */
import { withSentry } from "@sentry/cloudflare";
import { createApp } from "./app.ts";
import { handleScheduled } from "./cron/index.ts";
import type { Bindings } from "./env.ts";
import { handleQueue } from "./jobs/consumer.ts";
import { sentryOptions } from "./lib/sentry.ts";

const app = createApp();

const handler = {
  fetch: app.fetch,
  queue: (batch, env, _ctx) => handleQueue(batch, env),
  scheduled: (controller, env, _ctx) => handleScheduled(controller, env),
} satisfies ExportedHandler<Bindings>;

const monitored = withSentry<Bindings, unknown, unknown, typeof handler>(sentryOptions, handler);

/** Sentry's wrapper only when a DSN is set (§7.5). */
const pick = (env: Bindings) => (env.SENTRY_DSN ? monitored : handler);

export default {
  fetch: (request: Request, env: Bindings, ctx: ExecutionContext) =>
    pick(env).fetch(request, env, ctx),
  queue: (batch, env, ctx) => pick(env).queue(batch, env, ctx),
  scheduled: (controller, env, ctx) => pick(env).scheduled(controller, env, ctx),
} satisfies ExportedHandler<Bindings>;
