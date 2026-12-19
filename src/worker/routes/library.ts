/**
 * Library routes (SPEC.md §4.7.7, FR-LIB, FR-OWN) and seller demand signals
 * (FR-DEM-01, 03, 05).
 */
import { Hono } from "hono";
import { z } from "zod";
import {
  copyIdSchema,
  createCopySchema,
  libraryCheckQuerySchema,
  libraryListQuerySchema,
  patchCopySchema,
} from "../../shared/schemas/library.ts";
import type { UserRow } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  checkOwnership,
  createCopy,
  getCopyDetail,
  listLibrary,
  patchCopy,
  removeCopy,
} from "../services/library.ts";
import {
  type DemandOwner,
  demandForCopy,
  wantedFromShelf,
  withDemandLevels,
} from "../services/marketplace/demand.ts";

function demandOwner(user: UserRow): DemandOwner {
  if (!user.fsa) throw new AppError("ONBOARDING_REQUIRED");
  return { id: user.id, fsa: user.fsa };
}

const copyParamSchema = z.object({ copyId: copyIdSchema });

export const libraryRoutes = new Hono<AppEnv>()
  .get("/library", requireRole("member"), validate("query", libraryListQuerySchema), async (c) => {
    const db = c.get("db");
    const { user } = authOf(c.get("auth"));
    const page = await listLibrary(db, c.get("config"), user.id, c.req.valid("query"));
    const items = await withDemandLevels(db, demandOwner(user), page.items, c.get("clock")());
    return c.json({ ...page, items });
  })
  .post("/library", requireRole("member"), validate("json", createCopySchema), async (c) => {
    const result = await createCopy(
      c.get("db"),
      c.get("config"),
      c.env.JOBS,
      authOf(c.get("auth")).user,
      c.req.valid("json"),
      c.get("clock")(),
    );
    return c.json(result, 201);
  })
  .get(
    "/library/check",
    requireRole("member"),
    validate("query", libraryCheckQuerySchema),
    async (c) =>
      c.json(
        await checkOwnership(
          c.get("db"),
          c.get("config"),
          authOf(c.get("auth")).user.id,
          c.req.valid("query"),
        ),
      ),
  )
  .get("/library/wanted-from-shelf", requireRole("member"), async (c) =>
    c.json(
      await wantedFromShelf(
        c.get("db"),
        c.get("config"),
        demandOwner(authOf(c.get("auth")).user),
        c.get("clock")(),
      ),
    ),
  )
  .get("/library/:copyId", requireRole("member"), validate("param", copyParamSchema), async (c) => {
    const db = c.get("db");
    const { user } = authOf(c.get("auth"));
    const detail = await getCopyDetail(
      db,
      c.get("config"),
      user.id,
      c.req.valid("param").copyId,
      c.get("clock")(),
    );
    const [withLevel] = await withDemandLevels(db, demandOwner(user), [detail], c.get("clock")());
    return c.json(withLevel ?? detail);
  })
  .get(
    "/library/:copyId/demand",
    requireRole("member"),
    validate("param", copyParamSchema),
    async (c) =>
      c.json(
        await demandForCopy(
          c.get("db"),
          demandOwner(authOf(c.get("auth")).user),
          c.req.valid("param").copyId,
          c.get("clock")(),
        ),
      ),
  )
  .patch(
    "/library/:copyId",
    requireRole("member"),
    validate("param", copyParamSchema),
    validate("json", patchCopySchema),
    async (c) =>
      c.json(
        await patchCopy(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user.id,
          c.req.valid("param").copyId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
      ),
  )
  .delete(
    "/library/:copyId",
    requireRole("member"),
    validate("param", copyParamSchema),
    async (c) => {
      await removeCopy(
        c.get("db"),
        c.env.JOBS,
        authOf(c.get("auth")).user.id,
        c.req.valid("param").copyId,
        c.get("clock")(),
      );
      return c.body(null, 204);
    },
  );
