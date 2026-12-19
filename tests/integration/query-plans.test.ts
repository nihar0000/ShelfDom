/**
 * Query-plan rule (SPEC.md §4.5, §8.2): hot queries never scan `copies` in full.
 * M3 hot queries: the library list and the ownership check. M4 adds the
 * unread counts and message polling.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { newId } from "../../src/shared/ids.ts";
import type { LibraryListQuery } from "../../src/shared/schemas/library.ts";
import { checkOwnership, listLibrary } from "../../src/worker/services/library.ts";
import {
  ensureConversation,
  listMessages,
  unreadConversationCount,
} from "../../src/worker/services/messaging.ts";
import { unreadNotificationCount } from "../../src/worker/services/notifications.ts";
import { seedWork } from "./catalog-fakes.ts";
import { db, seedUser, T0 } from "./helpers.ts";
import { seedCopy } from "./marketplace-helpers.ts";

/** Capture the SQL a service runs, then EXPLAIN QUERY PLAN each statement. */
async function plansFor(run: () => Promise<unknown>): Promise<string[]> {
  const statements: { sql: string; params: unknown[] }[] = [];
  const original = env.DB.prepare.bind(env.DB);
  env.DB.prepare = ((query: string) => {
    const stmt = original(query);
    const bind = stmt.bind.bind(stmt);
    stmt.bind = (...params: unknown[]) => {
      statements.push({ sql: query, params });
      return bind(...params);
    };
    return stmt;
  }) as typeof env.DB.prepare;
  try {
    await run();
  } finally {
    env.DB.prepare = original;
  }
  const plans: string[] = [];
  for (const { sql, params } of statements) {
    if (!/^\s*select/i.test(sql)) continue;
    const rows = await original(`EXPLAIN QUERY PLAN ${sql}`)
      .bind(...params)
      .all<{ detail: string }>();
    plans.push(rows.results.map((row) => row.detail).join(" | "));
  }
  return plans;
}

const config = { COVERS_BASE_URL: "https://covers.openlibrary.org" };

describe("§4.5 query plans", () => {
  it("§4.5 FR-OWN-03 the ownership check uses idx_copies_owner_work", async () => {
    const user = await seedUser("member");
    const workId = await seedWork("Plan Book", "Plan Author");
    const plans = await plansFor(() => checkOwnership(db, config, user.id, { workId }));
    const copiesPlan = plans.find((plan) => /copies USING/.test(plan));
    expect(copiesPlan).toContain("idx_copies_owner_work");
    for (const plan of plans) expect(plan).not.toMatch(/SCAN copies(?! USING)/);
  });

  for (const sort of ["recent", "title", "author", "rarity"] as const) {
    it(`§4.5 FR-LIB-01 the library list (${sort}) never scans copies in full`, async () => {
      const user = await seedUser("member");
      const query: LibraryListQuery = { sort, limit: 30 };
      const plans = await plansFor(() => listLibrary(db, config, user.id, query));
      expect(plans.length).toBeGreaterThan(0);
      for (const plan of plans) {
        expect(plan).toMatch(/copies USING (COVERING )?INDEX idx_copies_owner/);
        expect(plan).not.toMatch(/SCAN copies(?! USING)/);
      }
    });
  }

  it("§4.5 FR-NOTIF-01 the unread notification count uses its partial index", async () => {
    const user = await seedUser("member");
    const plans = await plansFor(() => unreadNotificationCount(db, user.id));
    expect(plans.join(" ")).toContain("idx_notifications_user_unread");
  });

  it("§4.5 FR-MSG-05 the unread conversation count never scans conversations or messages", async () => {
    const user = await seedUser("member");
    const plans = await plansFor(() => unreadConversationCount(db, user.id));
    const joined = plans.join(" ");
    expect(joined).toMatch(/idx_conv_(seller|buyer)/);
    expect(joined).toContain("idx_messages_conv");
    expect(joined).not.toMatch(/SCAN (conversations|messages)(?! USING)/);
  });

  it("§4.5 FR-MSG-04 polling for messages after an ID uses idx_messages_conv", async () => {
    const seller = await seedUser("member");
    const buyer = await seedUser("member");
    const workId = await seedWork("Poll Book", "Poll Author");
    const copy = await seedCopy(seller, workId);
    const { id } = await ensureConversation(db, copy, buyer.id, T0);
    const plans = await plansFor(() =>
      listMessages(db, buyer.id, id, { after: newId("msg", T0), limit: 30 }),
    );
    const messagePlan = plans.find((plan) => /messages/.test(plan));
    expect(messagePlan).toContain("idx_messages_conv");
    expect(messagePlan).not.toMatch(/USE TEMP B-TREE/);
  });
});
