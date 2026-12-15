/**
 * Shelf scan routes (SPEC.md §4.7.8, FR-SCAN, E-2.x, §6.6 RL_SCAN).
 */
import { Hono } from "hono";
import { z } from "zod";
import { SCAN_IMAGE_MAX_BYTES } from "../../shared/constants.ts";
import {
  confirmScanSchema,
  scanIdSchema,
  scanListQuerySchema,
  scanUploadQuerySchema,
} from "../../shared/schemas/scans.ts";
import type { AppEnv } from "../env.ts";
import { AppError } from "../lib/app-error.ts";
import { validate } from "../lib/validate.ts";
import { idempotency } from "../middleware/idempotency.ts";
import { enforceLimit } from "../middleware/rate-limit.ts";
import { authOf, requireRole } from "../middleware/require-role.ts";
import {
  checkImage,
  confirmScan,
  getScan,
  listScans,
  scanQuota,
  startScan,
} from "../services/scans.ts";

const scanParamSchema = z.object({ scanId: scanIdSchema });

export const scanRoutes = new Hono<AppEnv>()
  .post("/scans", requireRole("member"), validate("query", scanUploadQuerySchema), async (c) => {
    await enforceLimit(c, "RL_SCAN", "member-or-ip");
    const declared = Number(c.req.header("Content-Length") ?? "0");
    if (declared > SCAN_IMAGE_MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE");
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const mimeType = checkImage(c.req.header("Content-Type"), bytes);
    const scan = await startScan({
      db: c.get("db"),
      config: c.get("config"),
      clock: c.get("clock"),
      user: authOf(c.get("auth")).user,
      shelfLabel: c.req.valid("query").shelfLabel,
      image: { mimeType, bytes },
      enqueue: async (messages) => {
        await c.env.JOBS.sendBatch(messages.map((body) => ({ body })));
      },
    });
    return c.json(scan, 202);
  })
  .get("/scans", requireRole("member"), validate("query", scanListQuerySchema), async (c) =>
    c.json(await listScans(c.get("db"), authOf(c.get("auth")).user.id, c.req.valid("query"))),
  )
  .get("/scans/quota", requireRole("member"), async (c) =>
    c.json(
      await scanQuota(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.get("clock")(),
      ),
    ),
  )
  .get("/scans/:scanId", requireRole("member"), validate("param", scanParamSchema), async (c) =>
    c.json(
      await getScan(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user.id,
        c.req.valid("param").scanId,
      ),
    ),
  )
  .post(
    "/scans/:scanId/confirm",
    requireRole("member"),
    idempotency(),
    validate("param", scanParamSchema),
    validate("json", confirmScanSchema),
    async (c) => {
      const result = await confirmScan(
        c.get("db"),
        c.get("config"),
        authOf(c.get("auth")).user,
        c.req.valid("param").scanId,
        c.req.valid("json"),
        c.get("clock")(),
      );
      return c.json(result, 201);
    },
  );
