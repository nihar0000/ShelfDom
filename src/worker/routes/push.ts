/** Web Push subscriptions (SPEC.md §4.7.14, FR-NOTIF-02, §6.5 allowlist). */
import { Hono } from "hono";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../../shared/schemas/notifications.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { subscribe, unsubscribe } from "../services/push/subscriptions.ts";

export const pushRoutes = new Hono<AppEnv>()
  .use("/push/*", requireRole("member"))
  .post("/push/subscriptions", validate("json", pushSubscribeSchema), async (c) => {
    await subscribe(
      c.get("db"),
      authOf(c.get("auth")).user.id,
      c.req.valid("json"),
      c.req.header("User-Agent"),
      c.get("clock")(),
    );
    return c.body(null, 201);
  })
  .delete("/push/subscriptions", validate("json", pushUnsubscribeSchema), async (c) => {
    await unsubscribe(c.get("db"), authOf(c.get("auth")).user.id, c.req.valid("json").endpoint);
    return c.body(null, 204);
  });
