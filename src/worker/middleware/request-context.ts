/**
 * Request context (SPEC.md §4.6 tracing, §7.5 logging): assigns `req_<ulid>`,
 * a request-scoped logger and the clock, sets `X-Request-Id` and writes one
 * structured line per request. `configLoader` then validates the environment
 * (§6.8); it runs one level deeper so a configuration failure still flows
 * through the error handler and back here for the header and log line.
 */
import type { MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { newId } from "../../shared/ids.ts";
import { type AppEnv, loadConfig } from "../env.ts";
import { createLogger, type Logger } from "../lib/logger.ts";

export interface RequestContextOptions {
  clock?: () => number;
  logger?: Logger;
}

export function requestContext(options: RequestContextOptions = {}): MiddlewareHandler<AppEnv> {
  const clock = options.clock ?? Date.now;
  const rootLogger = options.logger ?? createLogger();
  return async (c, next) => {
    const started = clock();
    const requestId = newId("req", started);
    const logger = rootLogger.child({ requestId });
    c.set("requestId", requestId);
    c.set("clock", clock);
    c.set("logger", logger);
    c.set("errorCode", undefined);
    c.set("userHash", null);

    // Errors thrown further down are turned into responses by `app.onError`
    // before `next()` resolves, so this always sees the final response.
    await next();

    c.res.headers.set("X-Request-Id", requestId);
    const errorCode = c.get("errorCode");
    const cf = (c.req.raw as Request & { cf?: { colo?: unknown } }).cf;
    logger.info("request", {
      method: c.req.method,
      route: routePath(c),
      status: c.res.status,
      durationMs: clock() - started,
      userHash: c.get("userHash"),
      colo: typeof cf?.colo === "string" ? cf.colo : null,
      ...(errorCode ? { errorCode } : {}),
    });
  };
}

export function configLoader(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("config", loadConfig(c.env, c.get("logger")));
    await next();
  };
}
