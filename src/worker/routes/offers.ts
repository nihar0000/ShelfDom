/** Offers (SPEC.md §4.7.11, FR-OFF-01 to 12). */
import { Hono } from "hono";
import { z } from "zod";
import {
  counterOfferSchema,
  createOfferSchema,
  declineOfferSchema,
  offerIdSchema,
  offerListQuerySchema,
} from "../../shared/schemas/offers.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { idempotency } from "../middleware/idempotency.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  acceptOffer,
  counterOffer,
  createOffer,
  declineOffer,
  getOffer,
  listOffers,
  withdrawOffer,
} from "../services/marketplace/offers.ts";

const offerParamSchema = z.object({ offerId: offerIdSchema });

export const offerRoutes = new Hono<AppEnv>()
  .use("/offers", requireRole("member"))
  .use("/offers/*", requireRole("member"))
  .post("/offers", idempotency(), validate("json", createOfferSchema), async (c) =>
    c.json(
      await createOffer(
        c.get("db"),
        c.get("config"),
        c.env.JOBS,
        authOf(c.get("auth")).user,
        c.req.valid("json"),
        c.get("clock")(),
      ),
      201,
    ),
  )
  .get("/offers", validate("query", offerListQuerySchema), async (c) =>
    c.json(
      await listOffers(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("query"),
        c.get("clock")(),
      ),
    ),
  )
  .get("/offers/:offerId", validate("param", offerParamSchema), async (c) =>
    c.json(
      await getOffer(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").offerId,
        c.get("clock")(),
      ),
    ),
  )
  .post("/offers/:offerId/accept", idempotency(), validate("param", offerParamSchema), async (c) =>
    c.json(
      await acceptOffer(
        c.get("db"),
        c.get("config"),
        c.env.JOBS,
        authOf(c.get("auth")).user,
        c.req.valid("param").offerId,
        c.get("clock")(),
      ),
    ),
  )
  .post(
    "/offers/:offerId/decline",
    validate("param", offerParamSchema),
    validate("json", declineOfferSchema),
    async (c) =>
      c.json(
        await declineOffer(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").offerId,
          c.req.valid("json").reason,
          c.get("clock")(),
        ),
      ),
  )
  .post(
    "/offers/:offerId/counter",
    idempotency(),
    validate("param", offerParamSchema),
    validate("json", counterOfferSchema),
    async (c) =>
      c.json(
        await counterOffer(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("param").offerId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
        201,
      ),
  )
  .post("/offers/:offerId/withdraw", validate("param", offerParamSchema), async (c) =>
    c.json(
      await withdrawOffer(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("param").offerId,
        c.get("clock")(),
      ),
    ),
  );
