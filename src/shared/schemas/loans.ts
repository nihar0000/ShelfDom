/** Lending tracker (SPEC.md §4.7.14, FR-LOAN-01 to 07, §2.6 validation). */
import { z } from "zod";
import { LOAN_STATUS } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { workSchema } from "./books.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { copyIdSchema } from "./library.ts";
import { userOrFormerSchema } from "./me.ts";

export const loanIdSchema = z.string().regex(idPattern("lon"), { message: "Invalid loan." });

/** FR-LOAN-01: tomorrow to 365 days ahead (America/Toronto dates, checked in the service). */
export const LOAN_DUE_MAX_DAYS = 365;
/** FR-LOAN-04: the second reminder comes this many days after the due date. */
export const LOAN_REMINDER_REPEAT_DAYS = 7;

const borrowerNameSchema = cleanString({
  min: 1,
  max: 40,
  message: VALIDATION_MESSAGES.loanBorrower,
});
const dueAtSchema = z.iso.datetime({ error: VALIDATION_MESSAGES.loanDue });
const noteSchema = cleanString({
  max: 280,
  message: VALIDATION_MESSAGES.loanNote,
  multiline: true,
});

export const createLoanSchema = z
  .object({
    copyId: copyIdSchema,
    borrowerName: borrowerNameSchema.optional(),
    borrowerHandle: z.string().trim().toLowerCase().min(1).max(40).optional(),
    dueAt: dueAtSchema.optional(),
    note: noteSchema.optional(),
  })
  .strict()
  .refine((value) => (value.borrowerName === undefined) !== (value.borrowerHandle === undefined), {
    message: VALIDATION_MESSAGES.loanBorrower,
    path: ["borrowerName"],
  });
export type CreateLoanInput = z.input<typeof createLoanSchema>;

export const patchLoanSchema = z
  .object({ dueAt: dueAtSchema.nullable(), note: noteSchema.nullable() })
  .partial()
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "Change at least one field.",
  });
export type PatchLoanInput = z.input<typeof patchLoanSchema>;

export const loanListQuerySchema = z
  .object({
    role: z.enum(["lender", "borrower"]).default("lender"),
    status: z.enum(LOAN_STATUS).default("active"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type LoanListQuery = z.infer<typeof loanListQuerySchema>;

export const loanSchema = z.object({
  id: z.string(),
  copy: z.object({ id: z.string(), work: workSchema }),
  role: z.enum(["lender", "borrower"]),
  lender: userOrFormerSchema,
  borrower: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("member"), user: userOrFormerSchema }),
    z.object({ kind: z.literal("name"), name: z.string() }),
  ]),
  dueAt: z.iso.datetime().nullable(),
  note: z.string().nullable(),
  status: z.enum(LOAN_STATUS),
  overdue: z.boolean(),
  lentAt: z.iso.datetime(),
  returnedAt: z.iso.datetime().nullable(),
});
export type Loan = z.infer<typeof loanSchema>;
