/**
 * Catalogue routes (SPEC.md §4.7.6: search, ISBN, book detail, nearby listings;
 * FR-CAT, FR-OWN-02, FR-WANT), Tales (FR-TALE) and affiliate links (FR-AFF-01).
 */
import { and, count, eq, ne } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { DEFAULT_RADIUS_KM, RADIUS_OPTIONS_KM, type RadiusKm } from "../../shared/constants.ts";
import { fsasWithin } from "../../shared/geo/fsa.ts";
import { toIsbn13 } from "../../shared/isbn.ts";
import {
  BOOK_QUERY_MIN,
  bookDetailQuerySchema,
  bookSearchQuerySchema,
  workIdSchema,
} from "../../shared/schemas/books.ts";
import type { BookDetail } from "../../shared/schemas/library.ts";
import { workListingsQuerySchema } from "../../shared/schemas/listings.ts";
import { taleReportSchema } from "../../shared/schemas/tales.ts";
import type { Db } from "../db/client.ts";
import { copies, tales, users, wantedItems } from "../db/schema.ts";
import type { AppContext, AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { UpstreamError } from "../lib/upstream.ts";
import { validate } from "../lib/validate.ts";
import { authOf, memberOrNull, requireRole } from "../middleware/require-role.ts";
import { affiliateLinks } from "../services/affiliate.ts";
import { getWork } from "../services/catalog/open-library.ts";
import { lookupIsbn, searchBooks } from "../services/catalog/resolver.ts";
import {
  applyOlWork,
  editionsOfWork,
  getWorkRow,
  isStale,
  toEditionDto,
  toWorkDto,
  type WorkRow,
} from "../services/catalog/works-repo.ts";
import { ownedCopiesOfWorks, ownedWorkIds, toCopyDto } from "../services/library.ts";
import { searchListings, searchOrigin } from "../services/marketplace/listings.ts";
import { getTale, reportTale, requestTale } from "../services/tales.ts";
import { myWantedFor } from "../services/wanted.ts";

const PUBLIC_CACHE = "public, max-age=300";
const NEARBY_SCAN_LIMIT = 500;

/** The signed-in active member, or null (public routes personalize for members only). */
function memberOf(c: AppContext) {
  return memberOrNull(c.get("auth"));
}

/** §7.2: public catalogue responses are cacheable unless personalized. */
function cacheFor(c: AppContext, personalized: boolean) {
  if (!personalized) c.header("Cache-Control", PUBLIC_CACHE);
}

function asRadius(value: number): RadiusKm {
  return (RADIUS_OPTIONS_KM as readonly number[]).includes(value)
    ? (value as RadiusKm)
    : DEFAULT_RADIUS_KM;
}

/** FR-CAT-02: refresh a stale Open Library work on access; failures keep the cached copy. */
async function freshWork(c: AppContext, work: WorkRow): Promise<WorkRow> {
  const now = c.get("clock")();
  if (!work.olWorkKey || !isStale(work, now)) return work;
  try {
    const olWork = await getWork(c.get("config"), work.olWorkKey);
    if (!olWork) return work;
    await applyOlWork(c.get("db"), work, olWork, now);
    return (await getWorkRow(c.get("db"), work.id)) ?? work;
  } catch (error) {
    if (error instanceof UpstreamError) return work;
    throw error;
  }
}

/** Listings of one work near an FSA (idx_copies_listing_work), excluding the viewer's own. */
async function nearbyListings(
  db: Db,
  workId: string,
  originFsa: string,
  radiusKm: RadiusKm,
  viewerId: string | null,
): Promise<BookDetail["nearby"]> {
  const within = fsasWithin(originFsa, radiusKm);
  if (within.size === 0) return null;
  const rows = await db
    .select({
      ownerId: copies.ownerId,
      ownerFsa: copies.ownerFsa,
      visibility: copies.visibility,
      price: copies.askingPriceCents,
    })
    .from(copies)
    .innerJoin(users, eq(users.id, copies.ownerId))
    .where(
      and(
        eq(copies.workId, workId),
        eq(copies.availability, "available"),
        ne(copies.visibility, "private"),
        eq(users.status, "active"),
      ),
    )
    .limit(NEARBY_SCAN_LIMIT);
  const near = rows.filter((row) => within.has(row.ownerFsa) && row.ownerId !== viewerId);
  const prices = near.flatMap((row) =>
    row.visibility === "for_sale" && row.price !== null ? [row.price] : [],
  );
  return {
    listingCount: near.length,
    radiusKm,
    fromPriceCents: prices.length > 0 ? Math.min(...prices) : null,
  };
}

const workParamSchema = z.object({ workId: workIdSchema });

export const bookRoutes = new Hono<AppEnv>()
  .post(
    "/books/:workId/tale/report",
    requireRole("member"),
    validate("param", workParamSchema),
    validate("json", taleReportSchema),
    async (c) => {
      await reportTale(
        c.get("db"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").workId,
        c.req.valid("json"),
        c.get("clock")(),
      );
      return c.body(null, 202);
    },
  )
  .get("/books/:workId/tale", validate("param", workParamSchema), async (c) =>
    c.json(await getTale(c.get("db"), c.req.valid("param").workId)),
  )
  .post(
    "/books/:workId/tale",
    requireRole("member"),
    validate("param", workParamSchema),
    async (c) => {
      const { status, tale } = await requestTale(
        c.get("db"),
        c.get("config"),
        c.env.JOBS,
        c.req.valid("param").workId,
        c.get("clock")(),
      );
      return c.json(tale, status);
    },
  )
  .get("/books/search", validate("query", bookSearchQuerySchema), async (c) => {
    const { q, limit } = c.req.valid("query");
    if (q.length < BOOK_QUERY_MIN) throw new AppError("QUERY_TOO_SHORT");
    const db = c.get("db");
    const config = c.get("config");
    const rows = await searchBooks(db, config, q, limit, c.get("clock")());
    const member = memberOf(c);
    const owned = member
      ? await ownedWorkIds(
          db,
          member.id,
          rows.map((row) => row.id),
        )
      : null;
    cacheFor(c, member !== null);
    return c.json({
      items: rows.map((row) => ({
        ...toWorkDto(config, row),
        ownedByMe: owned ? owned.has(row.id) : null,
      })),
    });
  })
  .get("/books/isbn/:isbn", async (c) => {
    const isbn13 = toIsbn13(c.req.param("isbn"));
    if (!isbn13) throw new AppError("ISBN_INVALID");
    const config = c.get("config");
    const { work, edition } = await lookupIsbn(c.get("db"), config, isbn13, c.get("clock")());
    cacheFor(c, false);
    return c.json({ work: toWorkDto(config, work), edition: toEditionDto(config, edition, work) });
  })
  .get(
    "/books/:workId",
    validate("param", z.object({ workId: workIdSchema })),
    validate("query", bookDetailQuerySchema),
    async (c) => {
      const db = c.get("db");
      const config = c.get("config");
      const cached = await getWorkRow(db, c.req.valid("param").workId);
      if (!cached) throw new AppError("WORK_NOT_FOUND");
      const work = await freshWork(c, cached);
      const member = memberOf(c);
      const visitorFsa = c.req.valid("query").fsa?.toUpperCase() ?? null;
      const originFsa = member?.fsa ?? visitorFsa;
      const radiusKm = member ? asRadius(member.defaultRadiusKm) : DEFAULT_RADIUS_KM;

      const [editionRows, wanted, tale, nearby, mine, myWanted] = await Promise.all([
        editionsOfWork(db, work.id, 10),
        db
          .select({ n: count() })
          .from(wantedItems)
          .where(and(eq(wantedItems.workId, work.id), eq(wantedItems.status, "active")))
          .get(),
        db.select({ status: tales.status }).from(tales).where(eq(tales.workId, work.id)).get(),
        originFsa
          ? nearbyListings(db, work.id, originFsa, radiusKm, member?.id ?? null)
          : Promise.resolve(null),
        member ? ownedCopiesOfWorks(db, member.id, [work.id]) : Promise.resolve(null),
        member ? myWantedFor(db, config, member, work) : Promise.resolve(null),
      ]);

      const body: BookDetail = {
        work: toWorkDto(config, work),
        editions: editionRows.map((row) => toEditionDto(config, row, work)),
        nearby,
        wantedCount: wanted?.n ?? 0,
        myCopies: mine ? mine.map((row) => toCopyDto(config, row)) : null,
        myWanted,
        taleStatus: tale?.status ?? null,
        // FR-AFF-01: only when there's no listing within the viewer's radius.
        affiliate: nearby && nearby.listingCount > 0 ? null : affiliateLinks(config, work.id),
      };
      cacheFor(c, member !== null || visitorFsa !== null);
      return c.json(body);
    },
  )
  .get(
    "/books/:workId/listings",
    validate("param", z.object({ workId: workIdSchema })),
    validate("query", workListingsQuerySchema),
    async (c) => {
      const query = c.req.valid("query");
      const member = memberOf(c);
      const origin = searchOrigin(member, query.fsa, query.radiusKm);
      return c.json(
        await searchListings(
          c.get("db"),
          c.get("config"),
          { id: member?.id ?? null, fsa: origin.originFsa },
          { ...query, ...origin, workId: c.req.valid("param").workId },
        ),
      );
    },
  );
