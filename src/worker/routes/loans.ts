/** Lending tracker routes (SPEC.md §4.7.14, FR-LOAN). */
import { Hono } from "hono";
import { z } from "zod";
import {
  createLoanSchema,
  loanIdSchema,
  loanListQuerySchema,
  patchLoanSchema,
} from "../../shared/schemas/loans.ts";
import type { AppEnv } from "../env.ts";
import { validate } from "../lib/validate.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import { createLoan, deleteLoan, listLoans, patchLoan, returnLoan } from "../services/loans.ts";

const loanParamSchema = z.object({ loanId: loanIdSchema });

export const loanRoutes = new Hono<AppEnv>()
  .use("/loans", requireRole("member"))
  .use("/loans/*", requireRole("member"))
  .get("/loans", validate("query", loanListQuerySchema), async (c) =>
    c.json(
      await listLoans(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("query"),
        c.get("clock")(),
      ),
    ),
  )
  .post("/loans", validate("json", createLoanSchema), async (c) =>
    c.json(
      await createLoan(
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
  .patch(
    "/loans/:loanId",
    validate("param", loanParamSchema),
    validate("json", patchLoanSchema),
    async (c) =>
      c.json(
        await patchLoan(
          c.get("db"),
          c.get("config"),
          authOf(c.get("auth")).user,
          c.req.valid("param").loanId,
          c.req.valid("json"),
          c.get("clock")(),
        ),
      ),
  )
  .post("/loans/:loanId/return", validate("param", loanParamSchema), async (c) =>
    c.json(
      await returnLoan(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("param").loanId,
        c.get("clock")(),
      ),
    ),
  )
  .delete("/loans/:loanId", validate("param", loanParamSchema), async (c) => {
    await deleteLoan(c.get("db"), authOf(c.get("auth")).user.id, c.req.valid("param").loanId);
    return c.body(null, 204);
  });
