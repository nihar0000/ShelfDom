/** `/settings/data` (SPEC.md §2.1, FR-PRIV-01, FR-PRIV-02) and the unsubscribe notice (§4.7.17). */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { apiError, makeMe, PENDING_ME, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };

describe("Your data", () => {
  it("FR-PRIV-01 downloads the export, and shows the 24-hour limit", async () => {
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:export");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    let calls = 0;
    const api = stubApi(makeMe(), (call) => {
      if (call.path !== "/me/export") return undefined;
      calls += 1;
      return calls === 1
        ? { body: { exportedAt: "2026-12-19T00:00:00.000Z" } }
        : apiError(429, "EXPORT_COOLDOWN", "You can download your data once every 24 hours.");
    });
    const user = userEvent.setup();
    renderRoute("/settings/data");
    const button = await screen.findByRole("button", { name: "Download my data" }, WAIT);
    // jsdom renders both navigation breakpoints; check the page content.
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
    await user.click(button);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1), WAIT);
    expect(created).toHaveBeenCalledTimes(1);
    await user.click(button);
    expect(
      await screen.findByText("You can download your data once every 24 hours.", {}, WAIT),
    ).toBeInTheDocument();
    expect(api.find("GET", "/me/export")).toHaveLength(2);
  });

  it("FR-PRIV-02 deleting asks for the handle, then signs out", async () => {
    const me = makeMe();
    const api = stubApi(me, (call) =>
      call.method === "DELETE" && call.path === "/me"
        ? (call.body as { confirmHandle: string }).confirmHandle === me.handle
          ? { status: 202, body: { deleted: true } }
          : apiError(400, "CONFIRMATION_MISMATCH", "Type your handle exactly to confirm.")
        : undefined,
    );
    const user = userEvent.setup();
    const { router } = renderRoute("/settings/data");
    await user.click(await screen.findByRole("button", { name: "Delete my account" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    const input = within(dialog).getByLabelText(`Type your handle (${me.handle}) to confirm`, {
      exact: false,
    });
    const submit = within(dialog).getByRole("button", { name: "Delete forever" });
    expect(submit).toBeDisabled();
    await user.type(input, "wrong");
    await user.click(submit);
    expect(
      await within(dialog).findByText("Type your handle exactly to confirm.", {}, WAIT),
    ).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, me.handle ?? "");
    await user.click(submit);
    await waitFor(() => expect(router.state.location.pathname).toBe("/"), WAIT);
    expect(api.find("DELETE", "/me").at(-1)?.body).toEqual({ confirmHandle: me.handle });
  });

  it("FR-PRIV-02 a pending account confirms with its email", async () => {
    stubApi(PENDING_ME);
    const user = userEvent.setup();
    renderRoute("/settings/data");
    await user.click(await screen.findByRole("button", { name: "Delete my account" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    expect(
      within(dialog).getByLabelText("Type your email address to confirm", { exact: false }),
    ).toBeInTheDocument();
  });

  it("§4.7.17 the unsubscribe link lands on notification settings with a notice", async () => {
    stubApi(makeMe());
    renderRoute("/settings/notifications?unsubscribed=1");
    expect(
      await screen.findByText(/You're unsubscribed from the daily digest/, {}, WAIT),
    ).toBeInTheDocument();
  });
});
