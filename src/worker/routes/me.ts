/**
 * Current-account routes (SPEC.md §4.7.4, FR-ONB, FR-PROF, FR-PRIV).
 */
import { Hono } from "hono";
import {
  deleteAccountSchema,
  handleAvailableQuerySchema,
  onboardingRequestSchema,
  patchMeSchema,
  waitlistRequestSchema,
} from "../../shared/schemas/me.ts";
import type { AppContext, AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { clearSessionCookie } from "../services/auth/sessions.ts";
import { getCrest } from "../services/crest.ts";
import { deleteAccount, exportData } from "../services/privacy.ts";
import {
  acknowledgeScanNotice,
  checkHandle,
  completeOnboarding,
  joinWaitlist,
  type PatchMeInput,
  toMe,
  updateMe,
} from "../services/profile.ts";

function pendingUser(c: AppContext) {
  const { user } = authOf(c.get("auth"));
  if (user.status !== "pending_onboarding") throw new AppError("FORBIDDEN");
  return user;
}

export const meRoutes = new Hono<AppEnv>()
  .get("/me/crest", requireRole("member"), async (c) =>
    c.json(
      await getCrest(
        c.get("db"),
        c.get("config"),
        c.env.JOBS,
        authOf(c.get("auth")).user,
        c.get("clock")(),
      ),
    ),
  )
  .get("/me/export", requireRole("session"), async (c) => {
    const { filename, data } = await exportData(
      c.get("db"),
      authOf(c.get("auth")).user,
      c.get("clock")(),
    );
    return c.body(JSON.stringify(data, null, 2), 200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    });
  })
  .delete("/me", requireRole("session"), validate("json", deleteAccountSchema), async (c) => {
    await deleteAccount(
      c.get("db"),
      c.get("config"),
      c.env.JOBS,
      authOf(c.get("auth")).user,
      c.req.valid("json").confirmHandle,
      c.get("logger"),
      c.get("clock")(),
    );
    clearSessionCookie(c);
    return c.json({ deleted: true as const }, 202);
  })
  .get("/me", requireRole("session"), async (c) =>
    c.json(await toMe(c.get("db"), c.get("config"), authOf(c.get("auth")).user, c.get("clock")())),
  )
  .get(
    "/me/handle-available",
    requireRole("session"),
    validate("query", handleAvailableQuerySchema),
    async (c) => {
      const { user } = authOf(c.get("auth"));
      return c.json(
        await checkHandle(c.get("db"), c.req.valid("query").handle, user.id, c.get("clock")()),
      );
    },
  )
  .post(
    "/me/onboarding",
    requireRole("session"),
    validate("json", onboardingRequestSchema),
    async (c) => {
      const user = pendingUser(c);
      const now = c.get("clock")();
      const body = c.req.valid("json");
      const updated = await completeOnboarding(c.get("db"), c.get("config"), user, body, now);
      return c.json(await toMe(c.get("db"), c.get("config"), updated, now));
    },
  )
  .post(
    "/me/waitlist",
    requireRole("session"),
    validate("json", waitlistRequestSchema),
    async (c) => {
      const user = pendingUser(c);
      await joinWaitlist(c.get("db"), user, c.req.valid("json").postalCode, c.get("clock")());
      return c.json({ joined: true as const }, 201);
    },
  )
  .patch("/me", requireRole("member"), validate("json", patchMeSchema), async (c) => {
    const now = c.get("clock")();
    const { user } = authOf(c.get("auth"));
    const body = c.req.valid("json");
    const input = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined),
    ) as PatchMeInput;
    const updated = await updateMe(c.get("db"), c.get("config"), user, input, now);
    return c.json(await toMe(c.get("db"), c.get("config"), updated, now));
  })
  .post("/me/scan-notice", requireRole("member"), async (c) => {
    await acknowledgeScanNotice(c.get("db"), authOf(c.get("auth")).user.id, c.get("clock")());
    return c.body(null, 204);
  });
