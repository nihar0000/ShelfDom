/**
 * The Hono application and route mounting (SPEC.md §3.7, §4.6, §6.7).
 * Middleware order matters: request context (outermost) sees the final response,
 * security headers decorate every response including errors, the config loader
 * fails closed before any route runs, and `/api/v1` adds sessions, CSRF, rate
 * limits and activity tracking.
 */
import { Hono } from "hono";
import type { AppEnv } from "./env.ts";
import { activity } from "./middleware/activity.ts";
import { csrfProtection } from "./middleware/csrf.ts";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.ts";
import { apiRateLimits } from "./middleware/rate-limit.ts";
import {
  configLoader,
  type RequestContextOptions,
  requestContext,
} from "./middleware/request-context.ts";
import { securityHeaders } from "./middleware/security-headers.ts";
import { session } from "./middleware/session.ts";
import { adminRoutes } from "./routes/admin.ts";
import { affiliateRoutes } from "./routes/affiliate.ts";
import { authRoutes } from "./routes/auth.ts";
import { bookRoutes } from "./routes/books.ts";
import { configRoutes } from "./routes/config.ts";
import { conversationRoutes } from "./routes/conversations.ts";
import { emailRoutes } from "./routes/email.ts";
import { geoRoutes } from "./routes/geo.ts";
import { healthRoutes } from "./routes/health.ts";
import { libraryRoutes } from "./routes/library.ts";
import { listingRoutes } from "./routes/listings.ts";
import { loanRoutes } from "./routes/loans.ts";
import { meRoutes } from "./routes/me.ts";
import { notificationRoutes } from "./routes/notifications.ts";
import { offerRoutes } from "./routes/offers.ts";
import { pushRoutes } from "./routes/push.ts";
import { reviewRoutes } from "./routes/reviews.ts";
import { safetyRoutes } from "./routes/safety.ts";
import { scanRoutes } from "./routes/scans.ts";
import { seoRoutes } from "./routes/seo.ts";
import { tradeRoutes } from "./routes/trades.ts";
import { userRoutes } from "./routes/users.ts";
import { wantedRoutes } from "./routes/wanted.ts";

export function createApp(options: RequestContextOptions = {}) {
  const app = new Hono<AppEnv>();

  app.use(requestContext(options));
  app.use(securityHeaders());
  app.use(configLoader());

  // Same-origin only (§6.7): preflights get 204 with no CORS headers, so browsers
  // block cross-origin calls.
  app.options("*", (c) => c.body(null, 204));

  // /api/v1 pipeline (§4.6, §6.5, §6.6): session → CSRF and JSON-only → rate
  // limits (keyed by member once known) → daily activity → routes.
  app.use("/api/v1/*", session(), csrfProtection(), apiRateLimits(), activity());
  app.use("/api/v1/*", async (c, next) => {
    await next();
    // Authenticated or per-user responses are never cached (§4.6); public routes set their own.
    if (!c.res.headers.has("Cache-Control"))
      c.res.headers.set("Cache-Control", "private, no-store");
  });

  app.route("/api", healthRoutes);
  app.route("/api/v1", configRoutes);
  app.route("/api/v1", geoRoutes);
  app.route("/api/v1", authRoutes);
  app.route("/api/v1", meRoutes);
  app.route("/api/v1", bookRoutes);
  app.route("/api/v1", libraryRoutes);
  app.route("/api/v1", scanRoutes);
  app.route("/api/v1", listingRoutes);
  app.route("/api/v1", wantedRoutes);
  app.route("/api/v1", notificationRoutes);
  app.route("/api/v1", pushRoutes);
  app.route("/api/v1", offerRoutes);
  app.route("/api/v1", tradeRoutes);
  app.route("/api/v1", conversationRoutes);
  app.route("/api/v1", reviewRoutes);
  app.route("/api/v1", safetyRoutes);
  app.route("/api/v1", userRoutes);
  app.route("/api/v1", loanRoutes);
  app.route("/api/v1", emailRoutes);
  app.route("/api/v1", adminRoutes);
  app.route("/", affiliateRoutes);
  app.route("/", seoRoutes);

  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}

export type App = ReturnType<typeof createApp>;
