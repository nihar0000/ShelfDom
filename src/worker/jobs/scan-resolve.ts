/**
 * `scan.resolve` job (SPEC.md §4.8, FR-SCAN-08, FR-SCAN-09). Items the
 * subrequest budget couldn't cover are re-queued as a new message.
 */
import type { Db } from "../db/client.ts";
import type { AppConfig, Bindings } from "../env.ts";
import type { SubrequestBudget } from "../lib/upstream.ts";
import { resolveScanChunk } from "../services/scans.ts";
import type { ScanResolveMessage } from "./messages.ts";

export async function handleScanResolve(
  env: Pick<Bindings, "JOBS">,
  db: Db,
  config: AppConfig,
  message: ScanResolveMessage,
  now: number,
  budget: SubrequestBudget,
): Promise<void> {
  const leftover = await resolveScanChunk(db, config, message, now, budget);
  if (leftover.length > 0) {
    await env.JOBS.send({ type: "scan.resolve", v: 1, scanId: message.scanId, itemIds: leftover });
  }
}
