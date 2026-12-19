/** `GET /go/:retailer/:workId` (SPEC.md §4.7.17, FR-AFF-02): 302 to the retailer, counted per day. */
import { Hono } from "hono";
import { workIdSchema } from "../../shared/schemas/books.ts";
import { createDb } from "../db/client.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { isRetailer, retailerUrl } from "../services/affiliate.ts";
import { getWorkRow } from "../services/catalog/works-repo.ts";
import { incrementCounterStatement } from "../services/counters.ts";

export const affiliateRoutes = new Hono<AppEnv>().get("/go/:retailer/:workId", async (c) => {
  const { retailer, workId } = c.req.param();
  if (!isRetailer(retailer) || !workIdSchema.safeParse(workId).success)
    throw new AppError("NOT_FOUND");
  // Outside /api/v1, so the session middleware hasn't set up `db`.
  const db = createDb(c.env.DB);
  const work = await getWorkRow(db, workId);
  const url = work ? await retailerUrl(db, c.get("config"), retailer, work) : null;
  if (!url) throw new AppError("NOT_FOUND");
  await incrementCounterStatement(db, `affiliate_click:${retailer}`, c.get("clock")());
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex");
  c.header("Cache-Control", "no-store");
  return c.redirect(url, 302);
});
