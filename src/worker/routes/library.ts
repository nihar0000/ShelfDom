/**
 * Library routes (SPEC.md §4.7.7, FR-LIB, FR-OWN). `wanted-from-shelf` and
 * `/demand` arrive with demand signals in M4.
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
import type { AppEnv } from "../env.ts";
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

const copyParamSchema = z.object({ copyId: copyIdSchema });

export const libraryRoutes = new Hono<AppEnv>()
  .get("/library", requireRole("member"), validate("query", libraryListQuerySchema), async (c) =>
    c.json(
      await listLibrary(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("query"),
      ),
    ),
  )
  .post("/library", requireRole("member"), validate("json", createCopySchema), async (c) => {
    const result = await createCopy(
      c.get("db"),
      c.get("config"),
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
  .get("/library/:copyId", requireRole("member"), validate("param", copyParamSchema), async (c) =>
    c.json(
      await getCopyDetail(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").copyId,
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
        authOf(c.get("auth")).user.id,
        c.req.valid("param").copyId,
        c.get("clock")(),
      );
      return c.body(null, 204);
    },
  );
