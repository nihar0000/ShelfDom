/** Public profiles (SPEC.md §4.7.5, FR-PROF-01 to 04). Visitors may call these. */
import { Hono } from "hono";
import { handleParamSchema } from "../../shared/schemas/safety.ts";
import type { AppEnv } from "../env.ts";
import { paginationQuerySchema } from "../lib/pagination.ts";
import { validate } from "../lib/validate.ts";
import { getPublicProfile, getPublicReviews, getPublicShelf } from "../services/public-profile.ts";

export const userRoutes = new Hono<AppEnv>()
  .get("/users/:handle", validate("param", handleParamSchema), async (c) =>
    c.json(
      await getPublicProfile(
        c.get("db"),
        c.get("config"),
        c.req.valid("param").handle,
        c.get("auth")?.user ?? null,
        c.get("clock")(),
      ),
    ),
  )
  .get(
    "/users/:handle/shelf",
    validate("param", handleParamSchema),
    validate("query", paginationQuerySchema),
    async (c) =>
      c.json(
        await getPublicShelf(
          c.get("db"),
          c.get("config"),
          c.req.valid("param").handle,
          c.get("auth")?.user ?? null,
          c.req.valid("query"),
        ),
      ),
  )
  .get(
    "/users/:handle/reviews",
    validate("param", handleParamSchema),
    validate("query", paginationQuerySchema),
    async (c) =>
      c.json(
        await getPublicReviews(
          c.get("db"),
          c.req.valid("param").handle,
          c.get("auth")?.user ?? null,
          c.req.valid("query"),
          c.get("clock")(),
        ),
      ),
  );
