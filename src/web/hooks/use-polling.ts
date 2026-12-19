/**
 * Visibility-aware polling (SPEC.md FR-MSG-04, PERF-08). Calls `poll` every
 * `fastMs` while the tab is visible; after `slowAfterMs` with no change in
 * `activity` it slows to `slowMs`. Hidden tabs don't poll; becoming visible
 * polls at once and restarts the fast cadence.
 */
import { useEffect, useRef } from "react";
import { usePageVisible } from "./use-page-visible.ts";

export interface PollingOptions {
  fastMs: number;
  slowMs?: number;
  slowAfterMs?: number;
  enabled?: boolean;
}

export const MESSAGE_POLLING: PollingOptions = {
  fastMs: 10_000,
  slowMs: 30_000,
  slowAfterMs: 120_000,
};
export const INBOX_POLL_MS = 60_000;

export function usePolling(poll: () => void, activity: unknown, options: PollingOptions): void {
  const { fastMs, slowMs = fastMs, slowAfterMs = Number.POSITIVE_INFINITY } = options;
  const enabled = options.enabled ?? true;
  const visible = usePageVisible();
  const pollRef = useRef(poll);
  pollRef.current = poll;
  const lastActivityAt = useRef(Date.now());

  // Any change in activity (a new message) restarts the fast cadence.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `activity` is the trigger itself
  useEffect(() => {
    lastActivityAt.current = Date.now();
  }, [activity]);

  const wasVisible = useRef(visible);
  useEffect(() => {
    if (!enabled || !visible) {
      wasVisible.current = visible;
      return;
    }
    if (!wasVisible.current) {
      wasVisible.current = true;
      lastActivityAt.current = Date.now();
      pollRef.current();
    }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const idle = Date.now() - lastActivityAt.current >= slowAfterMs;
      timer = setTimeout(
        () => {
          pollRef.current();
          schedule();
        },
        idle ? slowMs : fastMs,
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled, visible, fastMs, slowMs, slowAfterMs]);
}
