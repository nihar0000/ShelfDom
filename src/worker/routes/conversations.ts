/** Conversations and messages (SPEC.md §4.7.13, FR-MSG-01 to 08, §6.6 RL_MESSAGE). */
import { Hono } from "hono";
import { z } from "zod";
import {
  conversationIdSchema,
  markConversationReadSchema,
  messagesQuerySchema,
  postMessageSchema,
  startConversationSchema,
} from "../../shared/schemas/messages.ts";
import type { AppEnv } from "../env.ts";
import { paginationQuerySchema } from "../lib/pagination.ts";
import { validate } from "../lib/validate.ts";
import { rateLimit } from "../middleware/rate-limit.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  getConversation,
  listConversations,
  listMessages,
  markConversationRead,
  postMessage,
  startConversation,
  unreadConversationCount,
} from "../services/messaging.ts";

const conversationParamSchema = z.object({ id: conversationIdSchema });

export const conversationRoutes = new Hono<AppEnv>()
  .use("/conversations", requireRole("member"))
  .use("/conversations/*", requireRole("member"))
  .get("/conversations", validate("query", paginationQuerySchema), async (c) =>
    c.json(
      await listConversations(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("query"),
        c.get("clock")(),
      ),
    ),
  )
  .post(
    "/conversations",
    rateLimit("RL_MESSAGE", "member-or-ip"),
    validate("json", startConversationSchema),
    async (c) =>
      c.json(
        await startConversation(
          c.get("db"),
          c.get("config"),
          c.env.JOBS,
          authOf(c.get("auth")).user,
          c.req.valid("json"),
          c.get("clock")(),
        ),
        201,
      ),
  )
  // Registered before `/:id` so "unread-count" isn't read as an ID.
  .get("/conversations/unread-count", async (c) =>
    c.json({ count: await unreadConversationCount(c.get("db"), authOf(c.get("auth")).user.id) }),
  )
  .get("/conversations/:id", validate("param", conversationParamSchema), async (c) =>
    c.json(
      await getConversation(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").id,
        c.get("clock")(),
      ),
    ),
  )
  .get(
    "/conversations/:id/messages",
    validate("param", conversationParamSchema),
    validate("query", messagesQuerySchema),
    async (c) =>
      c.json(
        await listMessages(
          c.get("db"),
          authOf(c.get("auth")).user.id,
          c.req.valid("param").id,
          c.req.valid("query"),
        ),
      ),
  )
  .post(
    "/conversations/:id/messages",
    rateLimit("RL_MESSAGE", "member-or-ip"),
    validate("param", conversationParamSchema),
    validate("json", postMessageSchema),
    async (c) => {
      const { message, replay } = await postMessage(
        c.get("db"),
        c.env.JOBS,
        authOf(c.get("auth")).user,
        c.req.valid("param").id,
        c.req.valid("json"),
        c.get("clock")(),
      );
      return c.json(message, replay ? 200 : 201);
    },
  )
  .post(
    "/conversations/:id/read",
    validate("param", conversationParamSchema),
    validate("json", markConversationReadSchema),
    async (c) => {
      await markConversationRead(
        c.get("db"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").id,
        c.req.valid("json").lastMessageId,
      );
      return c.body(null, 204);
    },
  );
