/**
 * Notifications (SPEC.md §4.7.14, FR-NOTIF-01, FR-NOTIF-02, §13.5 wording;
 * M4 acceptance criterion 5).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Notification } from "../../src/shared/schemas/notifications.ts";
import type { Offer } from "../../src/shared/schemas/offers.ts";
import type { Page } from "../../src/worker/lib/pagination.ts";
import { type CatalogFakes, catalogFakes, seedWork } from "./catalog-fakes.ts";
import { type Actor, marketplaceApp, seedCopy } from "./marketplace-helpers.ts";

let fakes: CatalogFakes;
beforeEach(() => {
  fakes = catalogFakes();
});
afterEach(() => fakes.restore());

async function list(actor: Actor, query = "") {
  return (await actor.req(`/api/v1/notifications${query}`)).json<Page<Notification>>();
}
async function unread(actor: Actor) {
  return (
    await (
      await actor.req("/api/v1/notifications/unread-count")
    ).json<{
      notifications: number;
    }>()
  ).notifications;
}

describe("notifications", () => {
  it("FR-NOTIF-01 §13.5 renders stored IDs into catalogue wording on read", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const buyer = await actor();
    const copy = await seedCopy(seller.user, await seedWork("The Notified Book", "N Author"));
    const res = await buyer.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: copy.id, kind: "cash", amountCents: 1250 },
    });
    const offer = await res.json<Offer>();
    const page = await list(seller);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      type: "offer_received",
      title: "New offer on The Notified Book",
      body: `@${buyer.user.handle} offered $12.50.`,
      href: `/offers/${offer.id}`,
      readAt: null,
    });
  });

  it("FR-NOTIF-02 marks chosen or all notifications read and filters unread", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const workId = await seedWork("Busy Book", "B Author");
    for (let i = 0; i < 3; i++) {
      const buyer = await actor();
      const copy = await seedCopy(seller.user, workId);
      await buyer.req("/api/v1/offers", {
        method: "POST",
        body: { copyId: copy.id, kind: "cash", amountCents: 500 },
      });
    }
    expect(await unread(seller)).toBe(3);
    const page = await list(seller, "?limit=2");
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).not.toBeNull();
    const first = page.items[0]?.id ?? "";
    const read = await seller.req("/api/v1/notifications/read", {
      method: "POST",
      body: { ids: [first] },
    });
    expect(read.status).toBe(204);
    expect(await unread(seller)).toBe(2);
    expect((await list(seller, "?unreadOnly=true")).items.map((n) => n.id)).not.toContain(first);
    await seller.req("/api/v1/notifications/read", { method: "POST", body: { all: true } });
    expect(await unread(seller)).toBe(0);
  });

  it("§4.7.14 a member only ever sees their own notifications", async () => {
    const { actor } = marketplaceApp();
    const seller = await actor();
    const buyer = await actor();
    const copy = await seedCopy(seller.user, await seedWork("Private Book", "P Author"));
    await buyer.req("/api/v1/offers", {
      method: "POST",
      body: { copyId: copy.id, kind: "cash", amountCents: 500 },
    });
    const sellerIds = (await list(seller)).items.map((n) => n.id);
    expect((await list(buyer)).items).toHaveLength(0);
    // Marking another member's notification read does nothing.
    await buyer.req("/api/v1/notifications/read", { method: "POST", body: { ids: sellerIds } });
    expect(await unread(seller)).toBe(1);
  });
});
