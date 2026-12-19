/**
 * Cron dispatcher (SPEC.md §4.8). Handlers only select IDs and update or
 * enqueue, keeping CPU time minimal.
 */
import { createDb } from "../db/client.ts";
import { type Bindings, loadConfig } from "../env.ts";
import { createLogger } from "../lib/logger.ts";
import { every15Min } from "./every-15-min.ts";
import { maintenance } from "./maintenance.ts";
import { morning } from "./morning.ts";

export async function handleScheduled(
  controller: Pick<ScheduledController, "cron" | "scheduledTime">,
  env: Bindings,
): Promise<void> {
  const logger = createLogger({ cron: controller.cron });
  const db = createDb(env.DB);
  switch (controller.cron) {
    case "*/15 * * * *":
      await every15Min(db, loadConfig(env, logger), controller.scheduledTime, logger);
      break;
    case "30 7 * * *":
      await maintenance(db, env.JOBS, controller.scheduledTime, logger);
      break;
    case "0 14 * * *":
      await morning(db, loadConfig(env, logger), env.JOBS, controller.scheduledTime, logger);
      break;
    default:
      logger.warn("cron_unknown");
  }
}
