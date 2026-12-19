/** Wanted list routes (SPEC.md §4.7.9, FR-WANT). */
import { Hono } from "hono";
import { z } from "zod";
import {
  createWantedSchema,
  patchWantedSchema,
  wantedIdSchema,
  wantedListQuerySchema,
} from "../../shared/schemas/wanted.ts";
import type { AppEnv } from "../env.ts";
import { paginationQuerySchema } from "../lib/pagination.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  createWanted,
  getWanted,
  listWanted,
  patchWanted,
  removeWanted,
  wantedMatches,
} from "../services/wanted.ts";

const wantedParamSchema = z.object({ wantedId: wantedIdSchema });

export const wantedRoutes = new Hono<AppEnv>()
  .use("/wanted", requireRole("member"))
  .use("/wanted/*", requireRole("member"))
  .get("/wanted", validate("query", wantedListQuerySchema), async (c) =>
    c.json(
      await listWanted(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("query"),
      ),
    ),
  )
  .post("/wanted", validate("json", createWantedSchema), async (c) =>
    c.json(
      await createWanted(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("json"),
        c.get("clock")(),
      ),
      201,
    ),
  )
  .get("/wanted/:wantedId", validate("param", wantedParamSchema), async (c) =>
    c.json(
      await getWanted(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("param").wantedId,
      ),
    ),
  )
  .patch(
    "/wanted/:wantedId",
    validate("param", wantedParamSchema),
    validate("json", patchWantedSchema),
    async (c) =>
      c.json(
        await patchWanted(
          c.get("db"),
          c.get("config"),
          authOf(c.get("auth")).user,
          c.req.valid("param").wantedId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
      ),
  )
  .delete("/wanted/:wantedId", validate("param", wantedParamSchema), async (c) => {
    await removeWanted(
      c.get("db"),
      authOf(c.get("auth")).user.id,
      c.req.valid("param").wantedId,
      c.get("clock")(),
    );
    return c.body(null, 204);
  })
  .get(
    "/wanted/:wantedId/matches",
    validate("param", wantedParamSchema),
    validate("query", paginationQuerySchema),
    async (c) =>
      c.json(
        await wantedMatches(
          c.get("db"),
          c.get("config"),
          authOf(c.get("auth")).user,
          c.req.valid("param").wantedId,
          c.req.valid("query"),
        ),
      ),
  );
