/** FR-MSG-04 / PERF-08 polling cadence, with fake timers (M4 acceptance criterion 6). */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MESSAGE_POLLING, usePolling } from "../../src/web/hooks/use-polling.ts";

let visibility: DocumentVisibilityState = "visible";

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("FR-MSG-04 usePolling", () => {
  it("FR-MSG-04 polls every 10 s, slows to 30 s after 2 minutes without new messages", () => {
    const poll = vi.fn();
    renderHook(() => usePolling(poll, "msg-1", MESSAGE_POLLING));
    advance(10_000);
    expect(poll).toHaveBeenCalledTimes(1);
    advance(110_000); // t = 120 s: 12 fast polls in total
    expect(poll).toHaveBeenCalledTimes(12);
    advance(10_000); // idle now, so the next poll waits 30 s
    expect(poll).toHaveBeenCalledTimes(12);
    advance(20_000);
    expect(poll).toHaveBeenCalledTimes(13);
    advance(30_000);
    expect(poll).toHaveBeenCalledTimes(14);
  });

  it("FR-MSG-04 a new message restarts the fast cadence", () => {
    const poll = vi.fn();
    const { rerender } = renderHook(({ last }) => usePolling(poll, last, MESSAGE_POLLING), {
      initialProps: { last: "msg-1" },
    });
    advance(150_000); // slow by now
    const before = poll.mock.calls.length;
    rerender({ last: "msg-2" });
    advance(30_000); // the pending slow timer fires, then the cadence is fast again
    advance(10_000);
    expect(poll.mock.calls.length).toBe(before + 2);
  });

  it("PERF-08 stops while the tab is hidden and polls at once when it returns", () => {
    const poll = vi.fn();
    renderHook(() => usePolling(poll, "msg-1", MESSAGE_POLLING));
    setVisibility("hidden");
    advance(300_000);
    expect(poll).not.toHaveBeenCalled();
    setVisibility("visible");
    expect(poll).toHaveBeenCalledTimes(1);
    advance(10_000);
    expect(poll).toHaveBeenCalledTimes(2);
  });

  it("FR-MSG-04 does nothing while disabled", () => {
    const poll = vi.fn();
    renderHook(() => usePolling(poll, null, { ...MESSAGE_POLLING, enabled: false }));
    advance(60_000);
    expect(poll).not.toHaveBeenCalled();
  });
});
