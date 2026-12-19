/**
 * Conversations and messages (SPEC.md §4.7.13, FR-MSG-01 to 08; the
 * notifications unread count in §4.7.14; M4 acceptance criterion 4).
 */
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Conversation,
  hasScamPattern,
  type Message,
  type MessagesPage,
} from "../../src/shared/schemas/messages.ts";
import { copies, notifications } from "../../src/worker/db/schema.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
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

async function setup() {
  const app = marketplaceApp();
  const seller = await app.actor();
  const buyer = await app.actor();
  const workId = await seedWork("Message Book", "M Author");
  const copy = await seedCopy(seller.user, workId);
  return { ...app, seller, buyer, workId, copy };
}

function start(actor: Actor, copyId: string, body = "Is this still available?") {
  return actor.req("/api/v1/conversations", {
    method: "POST",
    body: { copyId, body, clientId: crypto.randomUUID() },
  });
}
function post(actor: Actor, conversationId: string, body: string, clientId = crypto.randomUUID()) {
  return actor.req(`/api/v1/conversations/${conversationId}/messages`, {
    method: "POST",
    body: { body, clientId },
  });
}
async function started(actor: Actor, copyId: string) {
  const res = await start(actor, copyId);
  expect(res.status).toBe(201);
  return res.json<{ conversation: Conversation; message: Message }>();
}
async function messages(actor: Actor, id: string, query = "") {
  return (await actor.req(`/api/v1/conversations/${id}/messages${query}`)).json<MessagesPage>();
}
async function unread(actor: Actor) {
  return (await actor.req("/api/v1/notifications/unread-count")).json<{
    notifications: number;
    messages: number;
  }>();
}

describe("POST /conversations", () => {
  it("FR-MSG-01 starts one conversation per copy and buyer and notifies the seller", async () => {
    const { seller, buyer, copy } = await setup();
    const first = await started(buyer, copy.id);
    expect(first.conversation).toMatchObject({ myRole: "buyer", readOnly: false });
    expect(first.message).toMatchObject({ kind: "text", mine: true });
    const again = await started(buyer, copy.id);
    expect(again.conversation.id).toBe(first.conversation.id);
    const kinds = await db
      .select({ type: notifications.type })
      .from(notifications)
      .where(eq(notifications.userId, seller.user.id));
    expect(kinds.map((k) => k.type)).toEqual(["message_received", "message_received"]);
    const list = await (await seller.req("/api/v1/conversations")).json<Page<Conversation>>();
    expect(list.items.map((c) => [c.id, c.myRole, c.unreadCount])).toEqual([
      [first.conversation.id, "seller", 2],
    ]);
  });

  it("FR-MSG-01 FR-MSG-07 refuses self, blocked members, non-listings and over-quota starts", async () => {
    const { seller, buyer, copy, workId, actor } = await setup();
    expect(await errorCode(await start(seller, copy.id))).toBe("CANNOT_MESSAGE_SELF");
    const privateCopy = await seedCopy(seller.user, workId, { visibility: "private" });
    expect(await errorCode(await start(buyer, privateCopy.id))).toBe("LISTING_NOT_FOUND");
    const blocked = await actor();
    await seedBlock(seller.user.id, blocked.user.id);
    expect(await errorCode(await start(blocked, copy.id))).toBe("BLOCKED");

    const fresh = await actor({ createdAt: T0 - 3_600_000 });
    for (let i = 0; i < 5; i++) {
      const listing = await seedCopy(seller.user, workId);
      expect((await start(fresh, listing.id)).status).toBe(201);
    }
    const sixth = await seedCopy(seller.user, workId);
    const limited = await start(fresh, sixth.id);
    expect(limited.status).toBe(429);
    expect(await errorCode(limited)).toBe("CONVERSATION_LIMIT");
  });
});

describe("messages", () => {
  it("FR-MSG-03 replaying a clientId returns the original message with 200", async () => {
    const { buyer, copy } = await setup();
    const { conversation } = await started(buyer, copy.id);
    const clientId = crypto.randomUUID();
    const first = await post(buyer, conversation.id, "Hello", clientId);
    expect(first.status).toBe(201);
    const replay = await post(buyer, conversation.id, "Hello", clientId);
    expect(replay.status).toBe(200);
    expect((await replay.json<Message>()).id).toBe((await first.json<Message>()).id);
    expect((await messages(buyer, conversation.id)).items).toHaveLength(2);
  });

  it("FR-MSG-04 pages with after and before in ascending order", async () => {
    const { buyer, seller, copy, clock } = await setup();
    const { conversation } = await started(buyer, copy.id);
    for (let i = 1; i <= 4; i++) {
      clock.advance(1000);
      await post(i % 2 ? seller : buyer, conversation.id, `Message ${i}`);
    }
    const latest = await messages(buyer, conversation.id, "?limit=3");
    expect(latest.items.map((m) => m.body)).toEqual(["Message 2", "Message 3", "Message 4"]);
    expect(latest.hasMoreBefore).toBe(true);
    const older = await messages(buyer, conversation.id, `?before=${latest.items[0]?.id}`);
    expect(older.items.map((m) => m.body)).toEqual(["Is this still available?", "Message 1"]);
    expect(older.hasMoreBefore).toBe(false);
    const newer = await messages(buyer, conversation.id, `?after=${latest.items[1]?.id}`);
    expect(newer.items.map((m) => m.body)).toEqual(["Message 4"]);
    const sameMs = await Promise.all([
      post(seller, conversation.id, "Same A"),
      post(seller, conversation.id, "Same B"),
    ]);
    const ids = await Promise.all(sameMs.map((r) => r.json<Message>()));
    expect(new Set(ids.map((m) => m.id)).size).toBe(2);
  });

  it("FR-MSG-05 tracks unread messages and moves the read marker forward only", async () => {
    const { buyer, seller, copy } = await setup();
    const { conversation } = await started(buyer, copy.id);
    await post(buyer, conversation.id, "Second");
    expect(await unread(seller)).toMatchObject({ messages: 1, notifications: 2 });
    expect((await unread(buyer)).messages).toBe(0);
    const page = await messages(seller, conversation.id);
    const last = page.items.at(-1)?.id ?? "";
    const first = page.items[0]?.id ?? "";
    const mark = (id: string) =>
      seller.req(`/api/v1/conversations/${conversation.id}/read`, {
        method: "POST",
        body: { lastMessageId: id },
      });
    expect((await mark(last)).status).toBe(204);
    expect((await unread(seller)).messages).toBe(0);
    await mark(first);
    expect((await unread(seller)).messages).toBe(0);
    await post(buyer, conversation.id, "Third");
    const count = await (await seller.req("/api/v1/conversations/unread-count")).json<{
      count: number;
    }>();
    expect(count.count).toBe(1);
  });

  it("FR-MSG-02 is read-only once the copy is no longer listed and nothing is open", async () => {
    const { buyer, seller, copy } = await setup();
    const { conversation } = await started(buyer, copy.id);
    await db.update(copies).set({ visibility: "private" }).where(eq(copies.id, copy.id));
    const res = await post(seller, conversation.id, "Sorry, I kept it");
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("CONVERSATION_READ_ONLY");
    const view = await (
      await buyer.req(`/api/v1/conversations/${conversation.id}`)
    ).json<Conversation>();
    expect(view.readOnly).toBe(true);
  });

  it("FR-MSG-02 a pending offer keeps the conversation open after delisting", async () => {
    const { buyer, seller, copy } = await setup();
    const offer = await buyer.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: copy.id, kind: "cash", amountCents: 800 },
    });
    const { conversationId } = await offer.json<{ conversationId: string }>();
    await db.update(copies).set({ availability: "reserved" }).where(eq(copies.id, copy.id));
    expect((await post(seller, conversationId, "Let me check")).status).toBe(201);
  });

  it("§4.7.13 conversations are visible to participants only and block posting when blocked", async () => {
    const { buyer, seller, copy, actor } = await setup();
    const { conversation } = await started(buyer, copy.id);
    const stranger = await actor();
    expect((await stranger.req(`/api/v1/conversations/${conversation.id}`)).status).toBe(404);
    expect((await post(stranger, conversation.id, "Hi")).status).toBe(404);
    await seedBlock(seller.user.id, buyer.user.id);
    expect(await errorCode(await post(buyer, conversation.id, "Hello?"))).toBe("BLOCKED");
  });
});

describe("FR-SAFE-06 scam pattern", () => {
  it("FR-SAFE-06 flags a link with payment pressure, not either alone", () => {
    expect(hasScamPattern("Send a deposit first at www.example.com")).toBe(true);
    expect(hasScamPattern("Pay with gift cards: https://pay.example.ca/x")).toBe(true);
    expect(hasScamPattern("Here's the cover: https://example.com/cover.jpg")).toBe(false);
    expect(hasScamPattern("Can you hold it? I'll bring a deposit")).toBe(false);
  });
});
