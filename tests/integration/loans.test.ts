/**
 * Lending tracker (SPEC.md §2.3.15, §4.7.14, FR-LOAN-01 to 07, E-7.1 to E-7.4).
 */
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, toIso } from "../../src/shared/dates.ts";
import type { Copy, CopyDetail } from "../../src/shared/schemas/library.ts";
import type { Loan } from "../../src/shared/schemas/loans.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import { copies, loans, notifications } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import {
  BORROWER_NAME_RETENTION_MS,
  eraseOldBorrowerNames,
  loanReminders,
} from "../../src/worker/services/loans.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, T0 } from "./helpers.ts";
import {
  type Actor,
  errorCode,
  marketplaceApp,
  seedBlock,
  seedCopy,
} from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

const TOMORROW = toIso(T0 + DAY_MS);

async function lend(actor: Actor, body: Record<string, unknown>) {
  return actor.req("/api/v1/loans", { method: "POST", body });
}

async function notificationsOf(userId: string, type: string) {
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.type, type)));
}

async function copyRow(id: string) {
  return db.select().from(copies).where(eq(copies.id, id)).get();
}

describe("POST /loans", () => {
  it("FR-LOAN-01 FR-LOAN-02 E-7.2 lends to a named friend, marks the copy lent and closes offers", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const buyer = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Lent Book", "A"));
    const offer = await (
      await buyer.req("/api/v1/offers", {
        method: "POST",
        body: { copyId: copy.id, kind: "cash", amountCents: 900 },
      })
    ).json<Offer>();

    const res = await lend(lender, {
      copyId: copy.id,
      borrowerName: " Priya ",
      dueAt: TOMORROW,
      note: "Bring it back by the weekend",
    });
    expect(res.status).toBe(201);
    const loan = await res.json<Loan>();
    expect(loan).toMatchObject({
      role: "lender",
      borrower: { kind: "name", name: "Priya" },
      status: "active",
      overdue: false,
      note: "Bring it back by the weekend",
    });
    expect((await copyRow(copy.id))?.availability).toBe("lent");
    const closed = await (await buyer.req(`/api/v1/offers/${offer.id}`)).json<{ offer: Offer }>();
    expect(closed.offer).toMatchObject({ status: "declined", declineReason: "unavailable" });
  });

  it("E-7.1 a reserved or already lent copy can't be lent", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const work = await seedWork("Busy Book", "A");
    const reserved = await seedCopy(lender.user, work, { availability: "reserved" });
    const res = await lend(lender, { copyId: reserved.id, borrowerName: "Sam" });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("COPY_NOT_AVAILABLE");

    const copy = await seedCopy(lender.user, work, { visibility: "private" });
    expect((await lend(lender, { copyId: copy.id, borrowerName: "Sam" })).status).toBe(201);
    const again = await lend(lender, { copyId: copy.id, borrowerName: "Kim" });
    expect(await errorCode(again)).toBe("COPY_NOT_AVAILABLE");
  });

  it("FR-LOAN-01 E-7.3 validates the borrower, due date and note", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Picky Book", "A"), {
      visibility: "private",
    });
    const unknown = await lend(lender, { copyId: copy.id, borrowerHandle: "nobody_here_x" });
    expect(unknown.status).toBe(404);
    expect(await errorCode(unknown)).toBe("BORROWER_NOT_FOUND");
    const self = await lend(lender, { copyId: copy.id, borrowerHandle: lender.user.handle });
    expect(await errorCode(self)).toBe("BORROWER_NOT_FOUND");
    for (const body of [
      { copyId: copy.id },
      { copyId: copy.id, borrowerName: "A", borrowerHandle: "b" },
      { copyId: copy.id, borrowerName: "x".repeat(41) },
      { copyId: copy.id, borrowerName: "A", dueAt: toIso(T0) },
      { copyId: copy.id, borrowerName: "A", dueAt: toIso(T0 + 367 * DAY_MS) },
      { copyId: copy.id, borrowerName: "A", note: "x".repeat(281) },
    ]) {
      const res = await lend(lender, body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect((await copyRow(copy.id))?.availability).toBe("available");
  });

  it("FR-LOAN-03 a member borrower is notified and sees the loan, without the lender's note", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const borrower = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Shared Book", "A"), {
      visibility: "private",
    });
    const res = await lend(lender, {
      copyId: copy.id,
      borrowerHandle: borrower.user.handle?.toUpperCase(),
      note: "Private reminder",
    });
    expect(res.status).toBe(201);
    expect(await notificationsOf(borrower.user.id, "loan_created")).toHaveLength(1);

    const page = await (await borrower.req("/api/v1/loans?role=borrower")).json<Page<Loan>>();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ role: "borrower", note: null });
    expect(page.items[0]?.lender).toMatchObject({ handle: lender.user.handle });
    // The borrower can't change or return someone else's loan.
    const loanId = page.items[0]?.id;
    expect((await borrower.req(`/api/v1/loans/${loanId}/return`, { method: "POST" })).status).toBe(
      404,
    );
  });

  it("FR-SAFE-03 a blocked member can't be a borrower", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const borrower = await actor();
    await seedBlock(borrower.user.id, lender.user.id);
    const copy = await seedCopy(lender.user, await seedWork("Blocked Loan", "A"), {
      visibility: "private",
    });
    const res = await lend(lender, { copyId: copy.id, borrowerHandle: borrower.user.handle });
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe("BLOCKED");
  });
});

describe("loan lifecycle", () => {
  it("FR-LOAN-05 returning frees the copy and tells a member borrower; only returned loans delete", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const borrower = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Return Book", "A"), {
      visibility: "private",
    });
    const loan = await (
      await lend(lender, { copyId: copy.id, borrowerHandle: borrower.user.handle })
    ).json<Loan>();

    const active = await lender.req(`/api/v1/loans/${loan.id}`, { method: "DELETE" });
    expect(await errorCode(active)).toBe("LOAN_ACTIVE");

    const returned = await lender.req(`/api/v1/loans/${loan.id}/return`, { method: "POST" });
    expect(returned.status).toBe(200);
    expect(await returned.json<Loan>()).toMatchObject({ status: "returned", overdue: false });
    expect((await copyRow(copy.id))?.availability).toBe("available");
    expect(await notificationsOf(borrower.user.id, "loan_returned")).toHaveLength(1);

    const twice = await lender.req(`/api/v1/loans/${loan.id}/return`, { method: "POST" });
    expect(await errorCode(twice)).toBe("LOAN_NOT_ACTIVE");
    const history = await (await lender.req("/api/v1/loans?status=returned")).json<Page<Loan>>();
    expect(history.items.map((item) => item.id)).toContain(loan.id);
    expect((await lender.req(`/api/v1/loans/${loan.id}`, { method: "DELETE" })).status).toBe(204);
  });

  it("E-7.4 FR-LIB-01 an overdue loan shows on the library card and the copy page", async () => {
    const { actor, clock } = marketplaceApp();
    const lender = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Late Book", "A"), {
      visibility: "private",
    });
    const loan = await (
      await lend(lender, { copyId: copy.id, borrowerName: "Theo", dueAt: TOMORROW })
    ).json<Loan>();
    clock.advance(2 * DAY_MS);
    const page = await (await lender.req("/api/v1/library?limit=50")).json<Page<Copy>>();
    expect(page.items.find((item) => item.id === copy.id)?.activeLoan).toEqual({
      id: loan.id,
      borrowerLabel: "Theo",
      dueAt: TOMORROW,
      overdue: true,
    });
    const detail = await (await lender.req(`/api/v1/library/${copy.id}`)).json<CopyDetail>();
    expect(detail.activeLoan?.overdue).toBe(true);
    expect(detail.loanHistory).toHaveLength(1);
  });

  it("FR-LOAN-04 reminds on the due date and once more 7 days later, then stops", async () => {
    const { actor, queue } = marketplaceApp();
    const lender = await actor();
    const borrower = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Reminder Book", "A"), {
      visibility: "private",
    });
    await lend(lender, {
      copyId: copy.id,
      borrowerHandle: borrower.user.handle,
      dueAt: TOMORROW,
    });
    const count = async () => [
      (await notificationsOf(lender.user.id, "loan_due")).length,
      (await notificationsOf(borrower.user.id, "loan_due_borrower")).length,
    ];
    await loanReminders(db, queue, T0); // the day before: nothing
    expect(await count()).toEqual([0, 0]);
    await loanReminders(db, queue, T0 + DAY_MS); // due date
    expect(await count()).toEqual([1, 1]);
    await loanReminders(db, queue, T0 + 3 * DAY_MS); // not yet a week later
    expect(await count()).toEqual([1, 1]);
    await loanReminders(db, queue, T0 + 8 * DAY_MS); // 7 days after the due date
    expect(await count()).toEqual([2, 2]);
    await loanReminders(db, queue, T0 + 30 * DAY_MS); // never a third time
    expect(await count()).toEqual([2, 2]);
  });

  it("FR-LOAN-07 erases free-text borrower names 12 months after return", async () => {
    const { actor } = marketplaceApp();
    const lender = await actor();
    const copy = await seedCopy(lender.user, await seedWork("Old Loan", "A"), {
      visibility: "private",
    });
    const loan = await (await lend(lender, { copyId: copy.id, borrowerName: "Ana" })).json<Loan>();
    await lender.req(`/api/v1/loans/${loan.id}/return`, { method: "POST" });
    const nameOf = async () =>
      (await db.select().from(loans).where(eq(loans.id, loan.id)).get())?.borrowerName;
    await eraseOldBorrowerNames(db, T0 + BORROWER_NAME_RETENTION_MS - DAY_MS);
    expect(await nameOf()).toBe("Ana");
    await eraseOldBorrowerNames(db, T0 + BORROWER_NAME_RETENTION_MS + DAY_MS);
    expect(await nameOf()).toBeNull();
  });
});
