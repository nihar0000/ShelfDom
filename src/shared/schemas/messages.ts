/**
 * Conversations and messages (SPEC.md §4.7.1 `Conversation`, `Message`;
 * §4.7.13; FR-MSG; FR-SAFE-06 scam warning).
 */
import { z } from "zod";
import { MESSAGE_KIND } from "../enums.ts";
import { idPattern } from "../ids.ts";
import { workSchema } from "./books.ts";
import { cleanString, VALIDATION_MESSAGES } from "./common.ts";
import { copyIdSchema } from "./library.ts";
import { userOrFormerSchema } from "./me.ts";

export const conversationIdSchema = z
  .string()
  .regex(idPattern("cnv"), { message: "Invalid conversation." });
export const messageIdSchema = z.string().regex(idPattern("msg"), { message: "Invalid message." });

export const conversationSchema = z.object({
  id: z.string(),
  copy: z.object({ id: z.string(), work: workSchema }),
  counterpart: userOrFormerSchema,
  myRole: z.enum(["buyer", "seller"]),
  lastMessageAt: z.iso.datetime(),
  lastMessagePreview: z.string().nullable(),
  unreadCount: z.number().int(),
  readOnly: z.boolean(),
  activeOfferId: z.string().nullable(),
  tradeId: z.string().nullable(),
});
export type Conversation = z.infer<typeof conversationSchema>;

export const messageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  senderId: z.string().nullable(),
  kind: z.enum(MESSAGE_KIND),
  body: z.string(),
  systemEvent: z.string().nullable(),
  createdAt: z.iso.datetime(),
  mine: z.boolean(),
});
export type Message = z.infer<typeof messageSchema>;

export const messageBodySchema = cleanString({
  min: 1,
  max: 2000,
  multiline: true,
  message: VALIDATION_MESSAGES.messageBody,
});
/** Client-generated UUID that makes posting idempotent (FR-MSG-03). */
export const clientIdSchema = z.uuid();

export const postMessageSchema = z
  .object({ body: messageBodySchema, clientId: clientIdSchema })
  .strict();
export type PostMessageInput = z.infer<typeof postMessageSchema>;

export const startConversationSchema = z
  .object({ copyId: copyIdSchema, body: messageBodySchema, clientId: clientIdSchema })
  .strict();
export type StartConversationInput = z.infer<typeof startConversationSchema>;

export const messagesQuerySchema = z
  .object({
    after: messageIdSchema.optional(),
    before: messageIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .strict()
  .refine((value) => value.after === undefined || value.before === undefined, {
    message: "Send after or before, not both.",
  });
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

export const messagesPageSchema = z.object({
  items: z.array(messageSchema),
  hasMoreBefore: z.boolean(),
});
export type MessagesPage = z.infer<typeof messagesPageSchema>;

export const markConversationReadSchema = z.object({ lastMessageId: messageIdSchema }).strict();

const URL_PATTERN =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|ca|net|org|io|ly|me|co|app|xyz)\b/i;
const PRESSURE_PATTERN = /\b(?:deposit|pay first|send first|gift ?cards?|crypto)\b/i;

/**
 * FR-SAFE-06: a URL together with payment-pressure words. Advisory only: the
 * recipient sees a warning and the message is still delivered.
 */
export function hasScamPattern(text: string): boolean {
  return URL_PATTERN.test(text) && PRESSURE_PATTERN.test(text);
}
