/** Reports and blocks (SPEC.md §4.7.15, FR-SAFE-01 to 03). */
import { Hono } from "hono";
import {
  blockMemberSchema,
  createReportSchema,
  handleParamSchema,
} from "../../shared/schemas/safety.ts";
import type { AppEnv } from "../env.ts";
import { paginationQuerySchema } from "../lib/pagination.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { blockMember, createReport, listBlocks, unblockMember } from "../services/safety.ts";

export const safetyRoutes = new Hono<AppEnv>()
  .post("/reports", requireRole("member"), validate("json", createReportSchema), async (c) =>
    c.json(
      await createReport(
        c.get("db"),
        authOf(c.get("auth")).user,
        c.req.valid("json"),
        c.get("clock")(),
      ),
      201,
    ),
  )
  // Suspended members keep blocking (§4.7.15): it only ever protects them.
  .use("/blocks", requireRole("suspended-ok"))
  .use("/blocks/*", requireRole("suspended-ok"))
  .get("/blocks", validate("query", paginationQuerySchema), async (c) =>
    c.json(await listBlocks(c.get("db"), authOf(c.get("auth")).user.id, c.req.valid("query"))),
  )
  .post("/blocks", validate("json", blockMemberSchema), async (c) => {
    await blockMember(
      c.get("db"),
      authOf(c.get("auth")).user,
      c.req.valid("json").handle,
      c.get("clock")(),
    );
    return c.body(null, 201);
  })
  .delete("/blocks/:handle", validate("param", handleParamSchema), async (c) => {
    await unblockMember(c.get("db"), authOf(c.get("auth")).user, c.req.valid("param").handle);
    return c.body(null, 204);
  });
