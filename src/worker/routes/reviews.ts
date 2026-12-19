/** Editing and removing reviews (SPEC.md §4.7.12, FR-TRD-06). */
import { Hono } from "hono";
import { z } from "zod";
import { patchReviewSchema, reviewIdSchema } from "../../shared/schemas/trades.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { deleteReview, patchReview } from "../services/marketplace/trades.ts";

const reviewParamSchema = z.object({ reviewId: reviewIdSchema });

export const reviewRoutes = new Hono<AppEnv>()
  .use("/reviews/*", requireRole("member"))
  .patch(
    "/reviews/:reviewId",
    validate("param", reviewParamSchema),
    validate("json", patchReviewSchema),
    async (c) =>
      c.json(
        await patchReview(
          c.get("db"),
          authOf(c.get("auth")).user,
          c.req.valid("param").reviewId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
      ),
  )
  .delete("/reviews/:reviewId", validate("param", reviewParamSchema), async (c) => {
    await deleteReview(
      c.get("db"),
      authOf(c.get("auth")).user,
      c.req.valid("param").reviewId,
      c.get("clock")(),
    );
    return c.body(null, 204);
  });
