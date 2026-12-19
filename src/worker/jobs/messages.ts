/**
 * Queue message shapes (SPEC.md §4.8). Every message is a JSON object with a
 * `type` and `v: 1`. Later milestones add their job types to this union.
 */
import { z } from "zod";
import { SCAN_RESOLVE_CHUNK } from "../../shared/constants.ts";
import { idPattern } from "../../shared/ids.ts";

export const scanResolveMessageSchema = z.object({
  type: z.literal("scan.resolve"),
  v: z.literal(1),
  scanId: z.string().regex(idPattern("scn")),
  itemIds: z
    .array(z.string().regex(idPattern("sci")))
    .min(1)
    .max(SCAN_RESOLVE_CHUNK),
});
export type ScanResolveMessage = z.infer<typeof scanResolveMessageSchema>;

export const wantedMatchMessageSchema = z.object({
  type: z.literal("wanted.match"),
  v: z.literal(1),
  copyId: z.string().regex(idPattern("cpy")),
});
export type WantedMatchMessage = z.infer<typeof wantedMatchMessageSchema>;

export const pushSendMessageSchema = z.object({
  type: z.literal("push.send"),
  v: z.literal(1),
  userId: z.string().regex(idPattern("usr")),
  notificationId: z.string().regex(idPattern("ntf")),
});
export type PushSendMessage = z.infer<typeof pushSendMessageSchema>;

export const taleGenerateMessageSchema = z.object({
  type: z.literal("tale.generate"),
  v: z.literal(1),
  workId: z.string().regex(idPattern("wrk")),
});

export const crestRecomputeMessageSchema = z.object({
  type: z.literal("crest.recompute"),
  v: z.literal(1),
  userIds: z
    .array(z.string().regex(idPattern("usr")))
    .min(1)
    .max(25),
});
export type CrestRecomputeMessage = z.infer<typeof crestRecomputeMessageSchema>;

export const crestPercentilesMessageSchema = z.object({
  type: z.literal("crest.percentiles"),
  v: z.literal(1),
});

export const emailSendMessageSchema = z.object({
  type: z.literal("email.send"),
  v: z.literal(1),
  template: z.literal("digest"),
  userId: z.string().regex(idPattern("usr")),
});

export const accountPurgeMessageSchema = z.object({
  type: z.literal("account.purge"),
  v: z.literal(1),
  userId: z.string().regex(idPattern("usr")),
});

export const jobMessageSchema = z.discriminatedUnion("type", [
  scanResolveMessageSchema,
  wantedMatchMessageSchema,
  pushSendMessageSchema,
  taleGenerateMessageSchema,
  crestRecomputeMessageSchema,
  crestPercentilesMessageSchema,
  emailSendMessageSchema,
  accountPurgeMessageSchema,
]);
export type JobMessage = z.infer<typeof jobMessageSchema>;
