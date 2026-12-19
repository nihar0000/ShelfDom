/**
 * Privacy self-service and digests (SPEC.md §2.3.20 FR-PRIV-01/02, §4.7.4,
 * §4.7.15, §4.7.17, §6.11.5, §6.11.6, FR-NOTIF-04).
 */

import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS } from "../../src/shared/dates.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import type { Trade } from "../../src/shared/schemas/trades.ts";
import { maintenance } from "../../src/worker/cron/maintenance.ts";
import { morning } from "../../src/worker/cron/morning.ts";
import {
  auditLog,
  copies,
  dailyCounters,
  loans,
  messages,
  notifications,
  offers,
  sessions,
  trades,
  users,
  wantedItems,
} from "../../src/worker/db/schema.ts";
import { loadConfig } from "../../src/worker/env.ts";
import { createLogger } from "../../src/worker/lib/logger.ts";
import { type CatalogFakes, catalogFakes, drainJobs, seedWork } from "./catalog-fakes.ts";
import { db, seedUser, setCookieHeader, T0 } from "./helpers.ts";
import { type Actor, errorCode, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

const silentLogger = createLogger({}, { sink: () => {} });
let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

function remove(actor: Actor, confirmHandle: string) {
  return actor.req("/api/v1/me", { method: "DELETE", body: { confirmHandle } });
}

async function userRow(id: string) {
  return db.select().from(users).where(eq(users.id, id)).get();
}

describe("GET /me/export", () => {
  it("FR-PRIV-01 returns the member's data as an attachment, once per 24 hours", async () => {
    const { actor, clock } = marketplaceApp();
    const member = await actor();
    const other = await actor();
    const workId = await seedWork("Export Book", "E Author");
    const copy = await seedCopy(other.user, workId);
    await seedCopy(member.user, workId, { visibility: "private" });
    await member.req("/api/v1/conversations", {
      method: "POST",
      body: { copyId: copy.id, body: "Still available?", clientId: crypto.randomUUID() },
    });

    const res = await member.req("/api/v1/me/export");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toBe(
      `attachment; filename="shelfdom-export-${member.user.handle}-2026-12-07.json"`,
    );
    const data = await res.json<Record<string, unknown> & { user: { email: string } }>();
    expect(data.user.email).toBe(member.user.email);
    // M5 criterion 4: the counterpart appears by handle only, never by email or ID.
    expect(JSON.stringify(data)).not.toContain(other.user.email);
    expect(JSON.stringify(data)).not.toContain(other.user.id);
    expect(data).toMatchObject({
      copies: [{ title: "Export Book" }],
      conversations: [
        {
          bookTitle: "Export Book",
          counterpartHandle: other.user.handle,
          messages: [{ fromMe: true, body: "Still available?" }],
        },
      ],
      sessions: [{ userAgent: expect.any(String) }],
    });

    const again = await member.req("/api/v1/me/export");
    expect(again.status).toBe(429);
    expect(await errorCode(again)).toBe("EXPORT_COOLDOWN");
    clock.now += 24 * HOUR_MS + 1;
    expect((await member.req("/api/v1/me/export")).status).toBe(200);
  });
});

describe("DELETE /me", () => {
  it("FR-PRIV-02 §6.11.6 anonymises the account and closes its marketplace activity", async () => {
    const { actor, call, sent, queue, clock } = marketplaceApp();
    const member = await actor();
    const buyer = await actor();
    const bidder = await actor();
    const workId = await seedWork("Delete Book", "D Author");
    const traded = await seedCopy(member.user, workId);
    const listed = await seedCopy(member.user, workId);
    const lent = await seedCopy(member.user, workId, { visibility: "private" });

    // An arranging trade with `buyer`, and an open offer from `bidder`.
    const offer = await (
      await buyer.req("/api/v1/offers", {
        method: "POST",
        body: { copyId: traded.id, kind: "cash", amountCents: 900 },
      })
    ).json<Offer>();
    const { trade } = await (
      await member.req(`/api/v1/offers/${offer.id}/accept`, { method: "POST" })
    ).json<{ trade: Trade }>();
    const open = await (
      await bidder.req("/api/v1/offers", {
        method: "POST",
        body: { copyId: listed.id, kind: "cash", amountCents: 800 },
      })
    ).json<Offer>();
    const bidderCopy = await seedCopy(bidder.user, workId);
    await member.req("/api/v1/conversations", {
      method: "POST",
      body: { copyId: bidderCopy.id, body: "Mine is signed.", clientId: crypto.randomUUID() },
    });
    await member.req("/api/v1/wanted", { method: "POST", body: { workId } });
    await member.req("/api/v1/loans", {
      method: "POST",
      body: {
        copyId: lent.id,
        borrowerName: "Sam",
        dueAt: new Date(T0 + 7 * DAY_MS).toISOString(),
      },
    });

    const wrong = await remove(member, "not-my-handle");
    expect(wrong.status).toBe(400);
    expect(await errorCode(wrong)).toBe("CONFIRMATION_MISMATCH");

    const res = await remove(member, member.user.handle?.toUpperCase() ?? "");
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ deleted: true });
    expect(setCookieHeader(res, "sd_session")).toMatch(/Max-Age=0/);

    const row = await userRow(member.user.id);
    expect(row).toMatchObject({
      status: "deleted",
      email: `deleted+${member.user.id}@shelfdom.invalid`,
      displayName: "Former member",
      handle: null,
      bio: null,
      marketingOptIn: false,
      deletedAt: T0,
    });
    expect(await db.select().from(sessions).where(eq(sessions.userId, member.user.id))).toEqual([]);
    expect((await db.select().from(trades).where(eq(trades.id, trade.id)).get())?.status).toBe(
      "cancelled",
    );
    expect(await db.select().from(offers).where(eq(offers.id, open.id)).get()).toMatchObject({
      status: "declined",
      declineReason: "unavailable",
    });
    const owned = await db.select().from(copies).where(eq(copies.ownerId, member.user.id));
    expect(owned.every((copy) => copy.availability === "removed")).toBe(true);
    const wanted = await db
      .select()
      .from(wantedItems)
      .where(eq(wantedItems.userId, member.user.id));
    expect(wanted.map((item) => item.status)).toEqual(["removed"]);
    const loan = await db.select().from(loans).where(eq(loans.lenderId, member.user.id)).get();
    expect(loan?.status).toBe("returned");
    const types = async (userId: string) =>
      (await db.select().from(notifications).where(eq(notifications.userId, userId))).map(
        (n) => n.type,
      );
    expect(await types(buyer.user.id)).toContain("trade_cancelled");
    expect(await types(bidder.user.id)).toContain("offer_declined");
    // The confirmation went to the address before it was replaced.
    expect(fakes.emails.map((email) => email.to)).toEqual([member.user.email]);
    // The old session no longer works, and the profile is gone.
    expect((await member.req("/api/v1/me")).status).toBe(401);
    expect((await call(`/api/v1/users/${member.user.handle}`)).status).toBe(404);

    // §6.11.6 purge, 30 days later.
    const message = await db
      .select()
      .from(messages)
      .where(eq(messages.senderId, member.user.id))
      .get();
    clock.now = T0 + 30 * DAY_MS;
    await maintenance(db, queue, clock.now, silentLogger);
    expect(sent.some((job) => job.type === "account.purge" && job.userId === member.user.id)).toBe(
      true,
    );
    await drainJobs(sent, queue, () => clock.now);
    expect(await userRow(member.user.id)).toBeUndefined();
    expect(message).toBeDefined();
    expect(
      await db
        .select()
        .from(messages)
        .where(eq(messages.id, message?.id ?? ""))
        .get(),
    ).toMatchObject({
      body: "[message deleted]",
      senderId: "usr_deleted",
    });
    // Copies with shared history stay, owned by the placeholder; the rest are gone.
    expect((await db.select().from(copies).where(eq(copies.id, traded.id)).get())?.ownerId).toBe(
      "usr_deleted",
    );
    expect(await db.select().from(copies).where(eq(copies.id, lent.id)).get()).toBeUndefined();
    const audit = await db.select().from(auditLog).where(eq(auditLog.action, "account.purge"));
    expect(audit).toHaveLength(1);
    expect(audit[0]?.targetId).not.toBe(member.user.id);
    expect(audit[0]?.targetId).toMatch(/^[0-9a-f]{16}$/);
  });

  it("FR-PRIV-02 a pending account confirms with its email; the last admin can't leave", async () => {
    const { call } = marketplaceApp();
    const pending = await seedUser("pending");
    const { sessionFor } = await import("./helpers.ts");
    const cookie = await sessionFor(pending);
    const res = await call("/api/v1/me", {
      method: "DELETE",
      cookie,
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: { confirmHandle: pending.email },
    });
    expect(res.status).toBe(202);
    expect((await userRow(pending.id))?.status).toBe("deleted");

    const admin = await seedUser("admin");
    const adminRes = await call("/api/v1/me", {
      method: "DELETE",
      cookie: await sessionFor(admin),
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: { confirmHandle: admin.handle },
    });
    expect(adminRes.status).toBe(409);
    expect(await errorCode(adminRes)).toBe("LAST_ADMIN");
  });
});

describe("Daily digest", () => {
  async function digestReader(actor: () => Promise<Actor>, overrides = {}) {
    const member = await actor();
    await db
      .update(users)
      .set({
        notifyPrefs: { ...member.user.notifyPrefs, digest: true },
        lastActiveAt: T0 - 2 * DAY_MS,
        ...overrides,
      })
      .where(eq(users.id, member.user.id));
    await db.insert(notifications).values({
      id: `ntf_${crypto.randomUUID().replaceAll("-", "").slice(0, 26)}`,
      userId: member.user.id,
      type: "crest_tier_up",
      data: { tier: "knight" },
      createdAt: T0 - DAY_MS,
    });
    return member;
  }

  it("FR-NOTIF-04 §6.11.5 sends one digest a day with a working one-click unsubscribe", async () => {
    const { actor, call, sent, queue, clock } = marketplaceApp();
    const reader = await digestReader(actor);
    const active = await digestReader(actor, { lastActiveAt: T0 - HOUR_MS });
    const config = loadConfig(env, silentLogger);

    await morning(db, config, queue, clock.now, silentLogger);
    const digestJobs = sent.filter((job) => job.type === "email.send");
    expect(digestJobs.map((job) => job.type === "email.send" && job.userId)).toContain(
      reader.user.id,
    );
    expect(digestJobs.map((job) => job.type === "email.send" && job.userId)).not.toContain(
      active.user.id,
    );
    // A repeated job sends nothing more the same day.
    sent.push(...digestJobs);
    await drainJobs(sent, queue, () => clock.now);
    const mine = fakes.emails.filter((email) => email.to === reader.user.email);
    expect(mine).toHaveLength(1);
    const email = mine[0];
    expect(email?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(email?.text).toContain(config.CONTACT_MAILING_ADDRESS);
    const link = email?.headers?.["List-Unsubscribe"]?.slice(1, -1) ?? "";
    const path = new URL(link).pathname + new URL(link).search;

    // RFC 8058: a form POST from the mail provider, without our Origin.
    const oneClick = await call(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://mail.example",
      },
      rawBody: new TextEncoder().encode("List-Unsubscribe=One-Click"),
    });
    expect(oneClick.status).toBe(200);
    expect((await userRow(reader.user.id))?.notifyPrefs.digest).toBe(false);

    // The signed-out GET shows a confirmation page; a tampered token is refused.
    expect((await call(path)).status).toBe(200);
    const bad = await call(`${path.slice(0, -2)}xx`);
    expect(bad.status).toBe(400);
    expect(await errorCode(bad)).toBe("TOKEN_INVALID");
  });

  it("FR-NOTIF-04 §6.6 digests stop when the email budget runs low", async () => {
    const { actor, sent, queue, clock } = marketplaceApp();
    await digestReader(actor);
    await db
      .insert(dailyCounters)
      .values({ day: Math.floor(T0 / DAY_MS), key: "emails_sent", count: 50 })
      .onConflictDoUpdate({ target: [dailyCounters.day, dailyCounters.key], set: { count: 50 } });
    await morning(db, loadConfig(env, silentLogger), queue, clock.now, silentLogger);
    expect(sent.filter((job) => job.type === "email.send")).toEqual([]);
  });
});
