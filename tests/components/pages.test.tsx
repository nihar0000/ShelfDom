import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { format, t } from "../../src/web/i18n/t.ts";
import { renderRoute } from "./render.tsx";

describe("§2.1 landing page", () => {
  it("§7.4 sets the landing title and renders one H1 with the primary action", async () => {
    const { container } = renderRoute("/");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Scan your shelf. Trade books nearby.",
    );
    expect(screen.getAllByRole("link", { name: "Scan your shelf" })[0]).toHaveAttribute(
      "href",
      "/login",
    );
    await waitFor(() =>
      expect(document.title).toBe("Shelfdom · Scan your shelf. Trade books nearby."),
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("A11Y-04 the public shell has header, nav, main and footer landmarks", () => {
    renderRoute("/");
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Footer" })).toBeInTheDocument();
    expect(screen.getByText(/GeoNames, licensed under CC BY 4.0/)).toBeInTheDocument();
  });
});

describe("§2.1 not-found and offline pages", () => {
  it("§2.1 unknown routes render the 404 page with noindex", async () => {
    renderRoute("/no/such/page");
    expect(
      screen.getByRole("heading", { level: 1, name: "This page has wandered off the shelf" }),
    ).toBeInTheDocument();
    // React 19 hoists document metadata into <head>.
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex",
    );
    await waitFor(() => expect(document.title).toBe("Page not found · Shelfdom"));
  });

  it("FR-PWA-02 the offline page explains the state and offers a retry", async () => {
    renderRoute("/offline");
    expect(screen.getByRole("heading", { level: 1, name: "You're offline" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Offline · Shelfdom"));
  });
});

describe("A11Y-05 route changes", () => {
  it("A11Y-05 moves focus to the new H1 and announces the page", async () => {
    const { router } = renderRoute("/");
    await userEvent.click(screen.getByRole("link", { name: "About" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/about"));
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "This page has wandered off the shelf",
    });
    await waitFor(() => expect(heading).toHaveFocus());
    await waitFor(() =>
      expect(
        screen.getByText("Page not found · Shelfdom", { selector: "[aria-live] *, [aria-live]" }),
      ).toBeInTheDocument(),
    );
  });
});

describe("§3.8 i18n", () => {
  it("§3.8 looks up strings and fills placeholders", () => {
    expect(t("common.reference", { requestId: "req_1" })).toBe("Reference: req_1");
    expect(t("errors.NOT_FOUND")).toBe("We couldn't find that.");
    expect(format("Hi {name}, {missing}", { name: "Ada" })).toBe("Hi Ada, {missing}");
    expect(format("No params")).toBe("No params");
  });

  it("§3.8 throws on keys that don't resolve to strings", () => {
    expect(() => t("common" as never)).toThrow("Message is not a string: common");
    expect(() => t("nope.key" as never)).toThrow("Missing message: nope.key");
  });
});
