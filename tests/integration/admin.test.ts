/** Admin and moderation (SPEC.md §2.3.19 FR-ADMIN-01 to 03, §4.7.16, §7.6, FR-TALE-03). */
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  AdminMetrics,
  AdminUser,
  ReportAdmin,
  ReportDetail,
} from "../../src/shared/schemas/admin.ts";
import { every15Min } from "../../src/worker/cron/every-15-min.ts";
import {
  auditLog,
  copies,
  dailyCounters,
  messages,
  notifications,
  tales,
  users,
} from "../../src/worker/db/schema.ts";
import { loadConfig } from "../../src/worker/env.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { db, T0 } from "./helpers.ts";
import { type Actor, errorCode, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

const silentLogger = createLogger({}, { sink: () => {} });
let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

async function setup() {
  const app = marketplaceApp();
  const admin = await app.actor({ role: "admin" });
  const seller = await app.actor();
  const buyer = await app.actor();
  return { ...app, admin, seller, buyer };
}

async function report(actor: Actor, body: Record<string, unknown>) {
  const res = await actor.req("/api/v1/reports", { method: "POST", body });
  expect(res.status).toBe(201);
  return (await res.json<{ id: string }>()).id;
}

function resolve(admin: Actor, id: string, body: Record<string, unknown>) {
  return admin.req(`/api/v1/admin/reports/${id}/resolve`, { method: "POST", body });
}

async function typesFor(userId: string) {
  return (await db.select().from(notifications).where(eq(notifications.userId, userId))).map(
    (n) => n.type,
  );
}

describe("Report queue", () => {
  it("FR-ADMIN-02 FR-ADMIN-03 lists open reports oldest first and shows message context, audit-logged", async () => {
    const { admin, seller, buyer, clock } = await setup();
    const workId = await seedWork("Queue Book", "Q Author");
    const copy = await seedCopy(seller.user, workId);
    const started = await buyer.req("/api/v1/conversations", {
      method: "POST",
      body: { copyId: copy.id, body: "Hello", clientId: crypto.randomUUID() },
    });
    const {
      conversation: { id: conversationId },
    } = await started.json<{ conversation: { id: string } }>();
    await seller.req(`/api/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      body: { body: "Pay first by gift card", clientId: crypto.randomUUID() },
    });
    const bad = await db
      .select()
      .from(messages)
      .where(
        and(eq(messages.conversationId, conversationId), eq(messages.senderId, seller.user.id)),
      )
      .get();
    const first = await report(buyer, {
      targetType: "user",
      targetId: seller.user.id,
      reason: "spam",
    });
    clock.now += 1000;
    const second = await report(buyer, {
      targetType: "message",
      targetId: bad?.id ?? "",
      reason: "scam_or_fraud",
    });

    const page = await (await admin.req("/api/v1/admin/reports")).json<Page<ReportAdmin>>();
    const ids = page.items.map((r) => r.id);
    expect(ids.indexOf(first)).toBeLessThan(ids.indexOf(second));
    expect(page.items.find((r) => r.id === first)?.targetUser).toMatchObject({
      handle: seller.user.handle,
    });

    const detail = await (await admin.req(`/api/v1/admin/reports/${second}`)).json<ReportDetail>();
    expect(detail.target).toMatchObject({ kind: "message", body: "Pay first by gift card" });
    expect(detail.context?.map((m) => m.reported)).toContain(true);
    expect(detail.context?.find((m) => m.reported)?.senderHandle).toBe(seller.user.handle);
    const audit = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorId, admin.user.id), eq(auditLog.action, "conversation.view")));
    expect(audit.map((a) => a.targetId)).toContain(conversationId);
  });

  it("FR-ADMIN-02 removing a message, warning and suspending act on the member and thank the reporter", async () => {
    const { admin, seller, buyer, call } = await setup();
    const workId = await seedWork("Action Book", "A Author");
    const copy = await seedCopy(seller.user, workId);
    const started = await buyer.req("/api/v1/conversations", {
      method: "POST",
      body: { copyId: copy.id, body: "Hi", clientId: crypto.randomUUID() },
    });
    const {
      conversation: { id: conversationId },
    } = await started.json<{ conversation: { id: string } }>();
    await seller.req(`/api/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      body: { body: "Rude words", clientId: crypto.randomUUID() },
    });
    const bad = await db.select().from(messages).where(eq(messages.senderId, seller.user.id)).get();

    // Remove the message.
    const removeId = await report(buyer, {
      targetType: "message",
      targetId: bad?.id ?? "",
      reason: "harassment",
    });
    const removed = await resolve(admin, removeId, {
      resolution: "content_removed",
      note: "Abusive.",
    });
    expect(removed.status).toBe(200);
    expect(await removed.json<ReportAdmin>()).toMatchObject({
      status: "actioned",
      resolution: "content_removed",
    });
    expect(
      (
        await db
          .select()
          .from(messages)
          .where(eq(messages.id, bad?.id ?? ""))
          .get()
      )?.body,
    ).toBe("[removed by a moderator]");
    expect(await typesFor(buyer.user.id)).toContain("report_resolved");
    const again = await resolve(admin, removeId, { resolution: "dismissed", note: "Twice." });
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("REPORT_NOT_OPEN");

    // Warn: needs the warning text.
    const warnId = await report(buyer, {
      targetType: "user",
      targetId: seller.user.id,
      reason: "harassment",
    });
    expect(
      (await resolve(admin, warnId, { resolution: "user_warned", note: "First." })).status,
    ).toBe(400);
    await resolve(admin, warnId, {
      resolution: "user_warned",
      note: "First warning.",
      warningText: "Please keep messages polite.",
    });
    expect(await typesFor(seller.user.id)).toContain("account_warning");

    // Take down a listing: the member keeps the book.
    const copyReport = await report(buyer, {
      targetType: "copy",
      targetId: copy.id,
      reason: "counterfeit",
    });
    await resolve(admin, copyReport, { resolution: "content_removed", note: "Pirated." });
    expect(await db.select().from(copies).where(eq(copies.id, copy.id)).get()).toMatchObject({
      visibility: "private",
      sellerNotes: null,
      availability: "available",
    });

    // Suspend, then unsuspend from the member view.
    const suspendId = await report(buyer, {
      targetType: "user",
      targetId: seller.user.id,
      reason: "scam_or_fraud",
    });
    await resolve(admin, suspendId, { resolution: "user_suspended", note: "Repeated scams." });
    expect(await db.select().from(users).where(eq(users.id, seller.user.id)).get()).toMatchObject({
      status: "suspended",
      suspendedReason: "Repeated scams.",
    });
    expect((await seller.req("/api/v1/offers")).status).toBe(403);
    const view = await (await admin.req(`/api/v1/admin/users/${seller.user.id}`)).json<AdminUser>();
    expect(view.user.status).toBe("suspended");
    expect(view.counts.reportsAgainst).toBeGreaterThanOrEqual(4);
    expect(
      (await admin.req(`/api/v1/admin/users/${seller.user.id}/unsuspend`, { method: "POST" }))
        .status,
    ).toBe(200);
    const twice = await admin.req(`/api/v1/admin/users/${seller.user.id}/unsuspend`, {
      method: "POST",
    });
    expect(await errorCode(twice)).toBe("NOT_SUSPENDED");
    const cant = await admin.req(`/api/v1/admin/users/${admin.user.id}/suspend`, {
      method: "POST",
      body: { reason: "No." },
    });
    expect(await errorCode(cant)).toBe("CANNOT_SUSPEND_ADMIN");
    const actions = (
      await db.select().from(auditLog).where(eq(auditLog.actorId, admin.user.id))
    ).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["report.resolve", "user.unsuspend"]));
    expect((await call(`/api/v1/admin/users/${seller.user.id}`)).status).toBe(404);
  });

  it("FR-TALE-03 removing a reported Tale clears it for rewriting and keeps the count", async () => {
    const { admin, buyer } = await setup();
    const workId = await seedWork("Tale Book", "T Author");
    await db.insert(tales).values({
      workId,
      status: "ready",
      hook: "A hook.",
      facts: ["A fact. [1]"],
      backstory: "A story.",
      sources: [],
      model: "test",
      generatedAt: T0,
      createdAt: T0,
      updatedAt: T0,
    });
    await buyer.req(`/api/v1/books/${workId}/tale/report`, {
      method: "POST",
      body: { reason: "inaccurate" },
    });
    const queued = await (await admin.req("/api/v1/admin/reports")).json<Page<ReportAdmin>>();
    const taleReport = queued.items.find((r) => r.targetType === "tale" && r.targetId === workId);
    expect(taleReport?.targetUser).toBeNull();
    const detail = await (
      await admin.req(`/api/v1/admin/reports/${taleReport?.id}`)
    ).json<ReportDetail>();
    expect(detail.target).toMatchObject({ kind: "tale", hook: "A hook.", reportCount: 1 });
    // A Tale has no member to warn.
    expect(
      (
        await resolve(admin, taleReport?.id ?? "", {
          resolution: "user_warned",
          note: "x",
          warningText: "y",
        })
      ).status,
    ).toBe(400);
    await resolve(admin, taleReport?.id ?? "", {
      resolution: "content_removed",
      note: "Wrong year.",
    });
    expect(await db.select().from(tales).where(eq(tales.workId, workId)).get()).toMatchObject({
      status: "unavailable",
      hook: null,
      retryAfter: null,
      reportCount: 1,
    });
    expect(await (await buyer.req(`/api/v1/books/${workId}/tale`)).json()).toMatchObject({
      status: "unavailable",
      retryAfter: null,
    });
  });
});

describe("Metrics and ops notices", () => {
  it("FR-ADMIN-01 reports counts and budgets", async () => {
    const { admin } = await setup();
    const res = await admin.req("/api/v1/admin/metrics");
    expect(res.status).toBe(200);
    const metrics = await res.json<AdminMetrics>();
    expect(metrics.members.total).toBeGreaterThanOrEqual(3);
    expect(metrics.ai.budget).toBe(200);
    expect(metrics.email.budget).toBe(90);
  });

  it("§7.6 admins are warned once a day when a budget passes 80%", async () => {
    const { admin, clock } = await setup();
    await db
      .insert(dailyCounters)
      .values({ day: Math.floor(clock.now / 86_400_000), key: "emails_sent", count: 80 })
      .onConflictDoUpdate({ target: [dailyCounters.day, dailyCounters.key], set: { count: 80 } });
    const config = loadConfig(env, silentLogger);
    await every15Min(db, config, clock.now, silentLogger);
    await every15Min(db, config, clock.now, silentLogger);
    const warnings = (await typesFor(admin.user.id)).filter((t) => t === "ops_budget_warning");
    expect(warnings).toHaveLength(1);
  });
});
