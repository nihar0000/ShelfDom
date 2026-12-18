/**
 * Notifications and push subscriptions (SPEC.md §4.7.1 `Notification`,
 * §4.7.14, FR-NOTIF, §6.5 push endpoint allowlist).
 */
import { z } from "zod";
import { idPattern } from "../ids.ts";

export const notificationSchema = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  href: z.string(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationListQuerySchema = z
  .object({
    unreadOnly: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .default(false),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

export const markReadSchema = z.union([
  z
    .object({
      ids: z
        .array(z.string().regex(idPattern("ntf")))
        .min(1)
        .max(100),
    })
    .strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
export type MarkReadInput = z.infer<typeof markReadSchema>;

export const unreadCountsSchema = z.object({
  notifications: z.number().int(),
  messages: z.number().int(),
});
export type UnreadCounts = z.infer<typeof unreadCountsSchema>;

/** §6.5 SSRF rule: push endpoints must be https on a known push service. */
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const base64Url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/);

/** The endpoint check happens in the route so it maps to `PUSH_ENDPOINT_INVALID`. */
export const pushSubscribeSchema = z
  .object({
    endpoint: z.string().max(1000),
    keys: z.object({ p256dh: base64Url.max(200), auth: base64Url.max(100) }).strict(),
  })
  .strict();
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(1000) }).strict();
