/**
 * `GET /api/health` (SPEC.md §4.7.2, §7.5): runs `SELECT 1` against D1 and
 * returns the release version. Public; used by UptimeRobot and deploy smoke tests.
 */
import { Hono } from "hono";
import { toIso } from "../../shared/dates.ts";
import type { HealthResponse } from "../../shared/schemas/common.ts";
import { APP_VERSION, type AppEnv } from "../env.ts";

export const healthRoutes = new Hono<AppEnv>().get("/health", async (c) => {
  let db: "ok" | "fail" = "ok";
  try {
    const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    if (row?.ok !== 1) db = "fail";
  } catch (error) {
    c.get("logger").error("health_db_failed", { error });
    db = "fail";
  }
  const body: HealthResponse = {
    status: db === "ok" ? "ok" : "fail",
    version: APP_VERSION,
    time: toIso(c.get("clock")()),
    checks: { db },
  };
  c.header("Cache-Control", "no-store");
  return c.json(body, db === "ok" ? 200 : 503);
});
