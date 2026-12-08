/**
 * The Hono application and route mounting (SPEC.md §3.7, §4.6, §6.7).
 * Middleware order matters: request context (outermost) sees the final response,
 * security headers decorate every response including errors, and the config
 * loader fails closed before any route runs.
 */
import { Hono } from "hono";
import type { AppEnv } from "./env.ts";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.ts";
import {
  configLoader,
  type RequestContextOptions,
  requestContext,
} from "./middleware/request-context.ts";
import { securityHeaders } from "./middleware/security-headers.ts";
import { configRoutes } from "./routes/config.ts";
import { healthRoutes } from "./routes/health.ts";

export function createApp(options: RequestContextOptions = {}) {
  const app = new Hono<AppEnv>();

  app.use(requestContext(options));
  app.use(securityHeaders());
  app.use(configLoader());

  // Same-origin only (§6.7): preflights get 204 with no CORS headers, so browsers
  // block cross-origin calls.
  app.options("*", (c) => c.body(null, 204));

  app.route("/api", healthRoutes);
  app.route("/api/v1", configRoutes);

  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}

export type App = ReturnType<typeof createApp>;
