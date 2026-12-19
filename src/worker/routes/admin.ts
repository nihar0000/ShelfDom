/**
 * Admin API (SPEC.md §4.7.16, FR-ADMIN-01 to 03). Anyone but an active admin
 * gets `404 NOT_FOUND`, so the API's existence isn't revealed (§2.1 rule 4).
 */
import { Hono } from "hono";
import { z } from "zod";
import {
  adminReportsQuerySchema,
  reportIdSchema,
  resolveReportSchema,
  suspendSchema,
  userIdSchema,
} from "../../shared/schemas/admin.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  adminMetrics,
  getAdminUser,
  getReportDetail,
  listReports,
  resolveReport,
  setSuspended,
} from "../services/moderation.ts";

const reportParam = z.object({ reportId: reportIdSchema });
const userParam = z.object({ userId: userIdSchema });

export const adminRoutes = new Hono<AppEnv>()
  .use("/admin/*", requireRole("admin"))
  .get("/admin/metrics", async (c) =>
    c.json(await adminMetrics(c.get("db"), c.get("config"), c.get("clock")())),
  )
  .get("/admin/reports", validate("query", adminReportsQuerySchema), async (c) =>
    c.json(await listReports(c.get("db"), c.req.valid("query"))),
  )
  .get("/admin/reports/:reportId", validate("param", reportParam), async (c) =>
    c.json(
      await getReportDetail(
        c.get("db"),
        authOf(c.get("auth")).user,
        c.req.valid("param").reportId,
        c.get("clock")(),
      ),
    ),
  )
  .post(
    "/admin/reports/:reportId/resolve",
    validate("param", reportParam),
    validate("json", resolveReportSchema),
    async (c) =>
      c.json(
        await resolveReport(
          c.get("db"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").reportId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
      ),
  )
  .get("/admin/users/:userId", validate("param", userParam), async (c) =>
    c.json(await getAdminUser(c.get("db"), c.req.valid("param").userId)),
  )
  .post(
    "/admin/users/:userId/suspend",
    validate("param", userParam),
    validate("json", suspendSchema),
    async (c) => {
      await setSuspended(
        c.get("db"),
        authOf(c.get("auth")).user,
        c.req.valid("param").userId,
        c.req.valid("json").reason,
        c.get("clock")(),
      );
      return c.json({ suspended: true as const });
    },
  )
  .post("/admin/users/:userId/unsuspend", validate("param", userParam), async (c) => {
    await setSuspended(
      c.get("db"),
      authOf(c.get("auth")).user,
      c.req.valid("param").userId,
      null,
      c.get("clock")(),
    );
    return c.json({ suspended: false as const });
  });
