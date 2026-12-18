/**
 * Listings and saved listings (SPEC.md §4.7.10, FR-LIST). Browsing is public:
 * visitors send an FSA, members use their own (FR-LIST-02).
 */
import { Hono } from "hono";
import { z } from "zod";
import { copyIdSchema } from "../../shared/schemas/library.ts";
import { listingDetailQuerySchema, listingsQuerySchema } from "../../shared/schemas/listings.ts";
import type { AppEnv } from "../env.ts";
import { paginationQuerySchema } from "../lib/pagination.ts";
import { validate } from "../lib/validate.ts";
import { authOf, memberOrNull, requireRole } from "../middleware/require-role.ts";
import {
  getListing,
  listSaved,
  saveListing,
  searchListings,
  searchOrigin,
  unsaveListing,
} from "../services/marketplace/listings.ts";

const copyParamSchema = z.object({ copyId: copyIdSchema });

export const listingRoutes = new Hono<AppEnv>()
  .get("/listings", validate("query", listingsQuerySchema), async (c) => {
    const query = c.req.valid("query");
    const member = memberOrNull(c.get("auth"));
    const origin = searchOrigin(member, query.fsa, query.radiusKm);
    return c.json(
      await searchListings(
        c.get("db"),
        c.get("config"),
        { id: member?.id ?? null, fsa: origin.originFsa },
        { ...query, ...origin },
      ),
    );
  })
  .get(
    "/listings/:copyId",
    validate("param", copyParamSchema),
    validate("query", listingDetailQuerySchema),
    async (c) => {
      const member = memberOrNull(c.get("auth"));
      return c.json(
        await getListing(
          c.get("db"),
          c.get("config"),
          { id: member?.id ?? null, fsa: member?.fsa ?? c.req.valid("query").fsa ?? null },
          c.req.valid("param").copyId,
          c.get("clock")(),
        ),
      );
    },
  )
  .put(
    "/listings/:copyId/save",
    requireRole("member"),
    validate("param", copyParamSchema),
    async (c) => {
      await saveListing(
        c.get("db"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").copyId,
        c.get("clock")(),
      );
      return c.body(null, 204);
    },
  )
  .delete(
    "/listings/:copyId/save",
    requireRole("member"),
    validate("param", copyParamSchema),
    async (c) => {
      await unsaveListing(c.get("db"), authOf(c.get("auth")).user.id, c.req.valid("param").copyId);
      return c.body(null, 204);
    },
  )
  .get("/saved", requireRole("member"), validate("query", paginationQuerySchema), async (c) => {
    const { user } = authOf(c.get("auth"));
    return c.json(
      await listSaved(
        c.get("db"),
        c.get("config"),
        { id: user.id, fsa: user.fsa },
        c.req.valid("query"),
      ),
    );
  });
