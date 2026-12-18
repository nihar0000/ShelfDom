/** Notifications (SPEC.md §4.7.14, FR-NOTIF-01, FR-NOTIF-02). */
import { Hono } from "hono";
import { markReadSchema, notificationListQuerySchema } from "../../shared/schemas/notifications.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { listNotifications, markNotificationsRead } from "../services/notifications.ts";

export const notificationRoutes = new Hono<AppEnv>()
  .use("/notifications", requireRole("member"))
  .use("/notifications/*", requireRole("member"))
  .get("/notifications", validate("query", notificationListQuerySchema), async (c) =>
    c.json(
      await listNotifications(
        c.get("db"),
        authOf(c.get("auth")).user.id,
        c.req.valid("query"),
        c.get("clock")(),
      ),
    ),
  )
  .post("/notifications/read", validate("json", markReadSchema), async (c) => {
    await markNotificationsRead(
      c.get("db"),
      authOf(c.get("auth")).user.id,
      c.req.valid("json"),
      c.get("clock")(),
    );
    return c.body(null, 204);
  });
