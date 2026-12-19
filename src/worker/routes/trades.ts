/** Trades and reviews (SPEC.md §4.7.12, FR-TRD-01 to 06). */
import { Hono } from "hono";
import { z } from "zod";
import {
  cancelTradeSchema,
  confirmTradeSchema,
  createReviewSchema,
  patchReviewSchema,
  reviewIdSchema,
  tradeIdSchema,
  tradeListQuerySchema,
} from "../../shared/schemas/trades.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { idempotency } from "../middleware/idempotency.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  cancelTrade,
  confirmTrade,
  createReview,
  deleteReview,
  getTrade,
  listTrades,
  patchReview,
} from "../services/marketplace/trades.ts";

const tradeParamSchema = z.object({ tradeId: tradeIdSchema });
const reviewParamSchema = z.object({ reviewId: reviewIdSchema });

export const tradeRoutes = new Hono<AppEnv>()
  .use("/trades", requireRole("member"))
  .use("/trades/*", requireRole("member"))
  .use("/reviews/*", requireRole("member"))
  .get("/trades", validate("query", tradeListQuerySchema), async (c) =>
    c.json(
      await listTrades(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("query"),
        c.get("clock")(),
      ),
    ),
  )
  .get("/trades/:tradeId", validate("param", tradeParamSchema), async (c) =>
    c.json(
      await getTrade(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").tradeId,
        c.get("clock")(),
      ),
    ),
  )
  .post(
    "/trades/:tradeId/confirm",
    idempotency(),
    validate("param", tradeParamSchema),
    validate("json", confirmTradeSchema),
    async (c) =>
      c.json(
        await confirmTrade(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").tradeId,
          c.req.valid("json").addToShelf,
          c.get("clock")(),
        ),
      ),
  )
  .post(
    "/trades/:tradeId/cancel",
    validate("param", tradeParamSchema),
    validate("json", cancelTradeSchema),
    async (c) =>
      c.json(
        await cancelTrade(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").tradeId,
          c.req.valid("json").reason,
          c.get("clock")(),
        ),
      ),
  )
  .post(
    "/trades/:tradeId/review",
    validate("param", tradeParamSchema),
    validate("json", createReviewSchema),
    async (c) =>
      c.json(
        await createReview(
          c.get("db"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").tradeId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
        201,
      ),
  )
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
