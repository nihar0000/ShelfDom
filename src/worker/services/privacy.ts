/**
 * Privacy self-service (SPEC.md §2.3.20 FR-PRIV, §4.7.4, §4.7.15, §6.11.6):
 * the data export, account deletion at request, and the 30-day purge.
 */
import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { EMAIL_SIGNIN_HARD_CAP, EXPORT_COOLDOWN_HOURS } from "../../shared/constants.ts";
import { HOUR_MS, toIso } from "../../shared/dates.ts";
import { newId } from "../../shared/ids.ts";
import { runBatch } from "../db/batch.ts";
import type { Db } from "../db/client.ts";
import {
  conversations,
  copies,
  editions,
  loans,
  messages,
  notifications,
  offers,
  reviews,
  scans,
  sessions,
  trades,
  type UserRow,
  users,
  wantedItems,
  works,
} from "../db/schema.ts";
import type { AppConfig } from "../env.ts";
import type { JobMessage } from "../jobs/messages.ts";
import { AppError } from "../lib/app-error.ts";
import type { Logger } from "../lib/logger.ts";
import { getCounter, incrementCounter } from "./counters.ts";
import { createResendSender } from "./email/sender.ts";
import { accountDeletedEmail } from "./email/templates.ts";
import { cancelTrade } from "./marketplace/trades.ts";
import { type NewNotification, notificationStatements, queueJobs } from "./notifications.ts";

const EXPORT_COOLDOWN_MS = EXPORT_COOLDOWN_HOURS * HOUR_MS;
/** The placeholder member that keeps a deleted member's shared history (§6.11.6). */
export const DELETED_USER_ID = "usr_deleted";

const iso = (ms: number | null) => (ms === null ? null : toIso(ms));

// ------------------------------------------------------------------- export

/** `GET /me/export` (FR-PRIV-01, §4.7.15): at most once per 24 hours. */
export async function exportData(
  db: Db,
  user: UserRow,
  now: number,
): Promise<{ filename: string; data: unknown }> {
  if (user.lastExportAt !== null && now - user.lastExportAt < EXPORT_COOLDOWN_MS) {
    throw new AppError("EXPORT_COOLDOWN");
  }
  const id = user.id;
  // shortcut: every row in one response; fine for personal libraries, stream it if exports approach the 10 ms CPU limit.
  const [
    copyRows,
    wantedRows,
    loanRows,
    offerRows,
    tradeRows,
    convRows,
    reviewRows,
    notes,
    scanRows,
    sessionRows,
  ] = await Promise.all([
    db
      .select({ copy: copies, title: works.title, authors: works.authors, isbn13: editions.isbn13 })
      .from(copies)
      .innerJoin(works, eq(works.id, copies.workId))
      .leftJoin(editions, eq(editions.id, copies.editionId))
      .where(eq(copies.ownerId, id)),
    db
      .select({ item: wantedItems, title: works.title })
      .from(wantedItems)
      .innerJoin(works, eq(works.id, wantedItems.workId))
      .where(eq(wantedItems.userId, id)),
    db
      .select({ loan: loans, title: works.title })
      .from(loans)
      .innerJoin(copies, eq(copies.id, loans.copyId))
      .innerJoin(works, eq(works.id, copies.workId))
      .where(or(eq(loans.lenderId, id), eq(loans.borrowerUserId, id))),
    db
      .select({ offer: offers, title: works.title })
      .from(offers)
      .innerJoin(copies, eq(copies.id, offers.copyId))
      .innerJoin(works, eq(works.id, copies.workId))
      .where(or(eq(offers.buyerId, id), eq(offers.sellerId, id))),
    db
      .select({ trade: trades, title: works.title })
      .from(trades)
      .innerJoin(copies, eq(copies.id, trades.copyId))
      .innerJoin(works, eq(works.id, copies.workId))
      .where(or(eq(trades.buyerId, id), eq(trades.sellerId, id))),
    db
      .select({
        conv: conversations,
        title: works.title,
        sellerHandle: sql<
          string | null
        >`(SELECT handle FROM users WHERE id = ${conversations.sellerId})`,
        buyerHandle: sql<
          string | null
        >`(SELECT handle FROM users WHERE id = ${conversations.buyerId})`,
      })
      .from(conversations)
      .innerJoin(copies, eq(copies.id, conversations.copyId))
      .innerJoin(works, eq(works.id, copies.workId))
      .where(or(eq(conversations.buyerId, id), eq(conversations.sellerId, id))),
    db
      .select()
      .from(reviews)
      .where(or(eq(reviews.reviewerId, id), eq(reviews.revieweeId, id))),
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, id))
      .orderBy(desc(notifications.createdAt)),
    db.select().from(scans).where(eq(scans.ownerId, id)),
    db.select().from(sessions).where(eq(sessions.userId, id)),
  ]);
  const convIds = convRows.map((row) => row.conv.id);
  const messageRows = convIds.length
    ? await db
        .select()
        .from(messages)
        .where(inArray(messages.conversationId, convIds))
        .orderBy(messages.createdAt)
    : [];

  await db.update(users).set({ lastExportAt: now }).where(eq(users.id, id));

  const review = (r: (typeof reviewRows)[number]) => ({
    tradeId: r.tradeId,
    rating: r.rating,
    comment: r.comment,
    removed: r.removedAt !== null,
    createdAt: iso(r.createdAt),
  });
  const data = {
    exportedAt: toIso(now),
    user: {
      email: user.email,
      handle: user.handle,
      displayName: user.displayName,
      bio: user.bio,
      fsa: user.fsa,
      createdAt: iso(user.createdAt),
      settings: {
        defaultRadiusKm: user.defaultRadiusKm,
        profileVisibility: user.profileVisibility,
        shelfPublic: user.shelfPublic,
        useGooglePhoto: user.useGooglePhoto,
        notifyPrefs: user.notifyPrefs,
        marketingOptIn: user.marketingOptIn,
        marketingOptInAt: iso(user.marketingOptInAt),
        termsVersion: user.termsVersion,
        termsAcceptedAt: iso(user.termsAcceptedAt),
        privacyVersion: user.privacyVersion,
        ageAttestedAt: iso(user.ageAttestedAt),
      },
    },
    copies: copyRows.map(({ copy, title, authors, isbn13 }) => ({
      title,
      authors,
      isbn13,
      visibility: copy.visibility,
      availability: copy.availability,
      condition: copy.condition,
      askingPriceCents: copy.askingPriceCents,
      sellerNotes: copy.sellerNotes,
      locationHint: copy.locationHint,
      createdAt: iso(copy.createdAt),
    })),
    wanted: wantedRows.map(({ item, title }) => ({
      title,
      maxPriceCents: item.maxPriceCents,
      radiusKm: item.radiusKm,
      note: item.note,
      alertMode: item.alertMode,
      status: item.status,
      createdAt: iso(item.createdAt),
    })),
    loans: loanRows.map(({ loan, title }) => ({
      title,
      role: loan.lenderId === id ? "lender" : "borrower",
      borrowerName: loan.lenderId === id ? loan.borrowerName : null,
      dueAt: iso(loan.dueAt),
      note: loan.lenderId === id ? loan.note : null,
      status: loan.status,
      lentAt: iso(loan.lentAt),
      returnedAt: iso(loan.returnedAt),
    })),
    offers: offerRows.map(({ offer, title }) => ({
      title,
      role: offer.buyerId === id ? "buyer" : "seller",
      fromMe: offer.proposerId === id,
      kind: offer.kind,
      amountCents: offer.amountCents,
      message: offer.message,
      status: offer.status,
      createdAt: iso(offer.createdAt),
    })),
    trades: tradeRows.map(({ trade, title }) => ({
      title,
      role: trade.buyerId === id ? "buyer" : "seller",
      kind: trade.kind,
      amountCents: trade.amountCents,
      status: trade.status,
      acceptedAt: iso(trade.acceptedAt),
      completedAt: iso(trade.completedAt),
    })),
    conversations: convRows.map(({ conv, title, sellerHandle, buyerHandle }) => ({
      id: conv.id,
      bookTitle: title,
      counterpartHandle: conv.sellerId === id ? buyerHandle : sellerHandle,
      messages: messageRows
        .filter((m) => m.conversationId === conv.id)
        .map((m) => ({ fromMe: m.senderId === id, body: m.body, createdAt: iso(m.createdAt) })),
    })),
    reviewsGiven: reviewRows.filter((r) => r.reviewerId === id).map(review),
    reviewsReceived: reviewRows.filter((r) => r.revieweeId === id).map(review),
    notifications: notes.map((n) => ({
      type: n.type,
      read: n.readAt !== null,
      createdAt: iso(n.createdAt),
    })),
    scans: scanRows.map((s) => ({
      shelfLabel: s.shelfLabel,
      detectedCount: s.detectedCount,
      createdAt: iso(s.createdAt),
    })),
    sessions: sessionRows.map((s) => ({
      createdAt: iso(s.createdAt),
      lastSeenAt: iso(s.lastSeenAt),
      userAgent: s.userAgent,
    })),
  };
  const filename = `shelfdom-export-${user.handle ?? "member"}-${toIso(now).slice(0, 10)}.json`;
  return { filename, data };
}

// ------------------------------------------------------------------- deletion

/** `DELETE /me` (FR-PRIV-02, §6.11.6 "at request"). */
export async function deleteAccount(
  db: Db,
  config: AppConfig,
  jobs: Queue<JobMessage>,
  user: UserRow,
  confirmation: string,
  logger: Logger,
  now: number,
): Promise<void> {
  const expected = user.status === "pending_onboarding" ? user.email : user.handle;
  if (!expected || confirmation.trim().toLowerCase() !== expected.toLowerCase()) {
    throw new AppError("CONFIRMATION_MISMATCH");
  }
  if (user.role === "admin") {
    const other = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.status, "active"), ne(users.id, user.id)))
      .get();
    if (!other) throw new AppError("LAST_ADMIN");
  }

  // 1. Confirmation email, best effort, while the address still exists.
  await sendAccountDeletedEmail(db, config, user.email, logger, now);

  // 4a. Arranging trades: cancelled (reason `other`), counterparts notified.
  const arranging = await db
    .select({ id: trades.id })
    .from(trades)
    .where(
      and(
        eq(trades.status, "arranging"),
        or(eq(trades.sellerId, user.id), eq(trades.buyerId, user.id)),
      ),
    );
  for (const trade of arranging) {
    try {
      await cancelTrade(db, config, jobs, user, trade.id, "other", now);
    } catch (error) {
      // A counterpart closing it at the same moment is fine; anything else must stop the deletion.
      if (!(error instanceof AppError && error.code === "TRADE_NOT_ARRANGING")) throw error;
    }
  }

  // 4b. Open offers: the member's own are withdrawn; ones sent to them are declined.
  const open = await db
    .select({ offer: offers, workId: copies.workId })
    .from(offers)
    .innerJoin(copies, eq(copies.id, offers.copyId))
    .where(
      and(
        eq(offers.status, "pending"),
        or(eq(offers.buyerId, user.id), eq(offers.sellerId, user.id)),
      ),
    );
  const declined = open.filter(({ offer }) => offer.proposerId !== user.id);
  const notices: NewNotification[] = declined.flatMap(({ offer, workId }) =>
    offer.proposerId
      ? [
          {
            userId: offer.proposerId,
            type: "offer_declined" as const,
            data: { offerId: offer.id, workId, actorId: user.id },
            push: true,
          },
        ]
      : [],
  );
  const notice = notificationStatements(db, notices, now);
  const mine = or(eq(offers.buyerId, user.id), eq(offers.sellerId, user.id));

  // 2, 3, 4c: one batch.
  await runBatch(db, [
    db
      .update(offers)
      .set({ status: "withdrawn", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.status, "pending"), eq(offers.proposerId, user.id))),
    db
      .update(offers)
      .set({ status: "declined", declineReason: "unavailable", respondedAt: now, updatedAt: now })
      .where(and(eq(offers.status, "pending"), mine)),
    ...notice.statements,
    db
      .update(copies)
      .set({ availability: "removed", updatedAt: now })
      .where(and(eq(copies.ownerId, user.id), ne(copies.availability, "removed"))),
    db
      .update(wantedItems)
      .set({ status: "removed", updatedAt: now })
      .where(and(eq(wantedItems.userId, user.id), eq(wantedItems.status, "active"))),
    db
      .update(loans)
      .set({ status: "returned", returnedAt: now, updatedAt: now })
      .where(and(eq(loans.lenderId, user.id), eq(loans.status, "active"))),
    db.run(sql`DELETE FROM sessions WHERE user_id = ${user.id}`),
    db.run(sql`DELETE FROM push_subscriptions WHERE user_id = ${user.id}`),
    db.run(sql`DELETE FROM oauth_accounts WHERE user_id = ${user.id}`),
    db
      .update(users)
      .set({
        status: "deleted",
        deletedAt: now,
        email: `deleted+${user.id}@shelfdom.invalid`,
        displayName: "Former member",
        handle: null,
        bio: null,
        googlePhotoUrl: null,
        useGooglePhoto: false,
        marketingOptIn: false,
        marketingOptInAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, user.id)),
  ]);
  await queueJobs(jobs, notice.pushes);
}

async function sendAccountDeletedEmail(
  db: Db,
  config: AppConfig,
  to: string,
  logger: Logger,
  now: number,
): Promise<void> {
  if (
    !config.RESEND_API_KEY ||
    (await getCounter(db, "emails_sent", now)) >= EMAIL_SIGNIN_HARD_CAP
  ) {
    logger.warn("account_deleted_email_skipped", {});
    return;
  }
  const sender = createResendSender({
    baseUrl: config.RESEND_BASE_URL,
    apiKey: config.RESEND_API_KEY,
    from: config.EMAIL_FROM,
  });
  try {
    await sender.send(accountDeletedEmail({ to, mailingAddress: config.CONTACT_MAILING_ADDRESS }));
    await incrementCounter(db, "emails_sent", now);
  } catch (error) {
    logger.warn("account_deleted_email_failed", { error });
  }
}

// ------------------------------------------------------------------- purge

/** `account.purge` (§6.11.6, 30 days later). Every step is safe to repeat. */
export async function purgeAccount(
  db: Db,
  userId: string,
  hashedId: string,
  now: number,
): Promise<void> {
  const user = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (user?.status !== "deleted") return;
  const referenced = sql`(id IN (SELECT copy_id FROM offers UNION SELECT swap_copy_id FROM offers WHERE swap_copy_id IS NOT NULL
    UNION SELECT copy_id FROM trades UNION SELECT swap_copy_id FROM trades WHERE swap_copy_id IS NOT NULL
    UNION SELECT copy_id FROM conversations))`;
  await runBatch(db, [
    // Previews quote the last message; hide it when the member wrote it.
    db.run(sql`UPDATE conversations SET last_message_preview = '[message deleted]'
      WHERE (seller_id = ${userId} OR buyer_id = ${userId})
        AND (SELECT sender_id FROM messages WHERE conversation_id = conversations.id ORDER BY created_at DESC, id DESC LIMIT 1) = ${userId}`),
    db.run(
      sql`UPDATE messages SET body = '[message deleted]', sender_id = ${DELETED_USER_ID} WHERE sender_id = ${userId}`,
    ),
    db.run(sql`UPDATE copies SET owner_id = ${DELETED_USER_ID}, seller_notes = NULL, location_hint = NULL,
      availability = 'removed', visibility = 'private', updated_at = ${now}
      WHERE owner_id = ${userId} AND ${referenced}`),
    db.run(
      sql`UPDATE loans SET borrower_name = 'Former member', updated_at = ${now} WHERE borrower_user_id = ${userId}`,
    ),
    // Cascades: sessions, scans, the remaining copies, wanted, saved, views, notifications, stats, reviews.
    db.run(sql`DELETE FROM users WHERE id = ${userId} AND status = 'deleted'`),
    db.run(sql`INSERT INTO audit_log (id, actor_id, action, target_type, target_id, metadata, created_at)
      VALUES (${newId("aud", now)}, NULL, 'account.purge', 'user', ${hashedId}, '{}', ${now})`),
  ]);
}
