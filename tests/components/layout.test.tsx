import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppShell } from "../../src/web/components/layout/app-shell.tsx";
import { AuthShell } from "../../src/web/components/layout/auth-shell.tsx";
import { PageHeader } from "../../src/web/components/layout/page-header.tsx";
import { ThemeSwitcher } from "../../src/web/components/layout/theme-switcher.tsx";
import {
  applyTheme,
  readThemeChoice,
  resolveTheme,
  setThemeChoice,
} from "../../src/web/lib/theme.ts";
import { renderWithRouter } from "./render.tsx";
import { setPrefersDark } from "./setup.ts";

describe("§5.4 AppShell", () => {
  it("§5.4 has a skip link, header slots, main landmark, rail and bottom tabs", () => {
    renderWithRouter(
      <AppShell
        search={<input aria-label="Search" />}
        headerActions={<button type="button">Bell</button>}
        aside={<p>Panel</p>}
        unreadMessages={3}
      >
        <h1>Home</h1>
      </AppShell>,
      "/library",
    );
    expect(screen.getByRole("link", { name: "Skip to main content" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("textbox", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByText("Panel")).toBeInTheDocument();
    const navs = screen.getAllByRole("navigation", { name: "Main" });
    expect(navs).toHaveLength(2);
    for (const name of ["Home", "Library", "Scan", "Explore"]) {
      expect(screen.getAllByRole("link", { name: new RegExp(`^${name}`) }).length).toBeGreaterThan(
        0,
      );
    }
    expect(screen.getAllByText("3 unread", { exact: false }).length).toBe(2);
    const libraryLinks = screen.getAllByRole("link", { name: /^Library/ });
    expect(libraryLinks.some((link) => link.getAttribute("aria-current") === "page")).toBe(true);
  });

  it("§5.2.4 caps the unread badge at 99+", () => {
    renderWithRouter(
      <AppShell unreadMessages={150}>
        <p>x</p>
      </AppShell>,
    );
    expect(screen.getByText("99+")).toBeInTheDocument();
  });
});

describe("§5.4 AuthShell and PageHeader", () => {
  it("§5.4 AuthShell centres content in main with a home link", () => {
    renderWithRouter(
      <AuthShell>
        <h1>Sign in</h1>
      </AuthShell>,
    );
    expect(screen.getByRole("main")).toContainElement(
      screen.getByRole("heading", { name: "Sign in" }),
    );
    expect(screen.getByRole("link", { name: "Shelfdom home" })).toHaveAttribute("href", "/");
  });

  it("A11Y-04 PageHeader renders the single H1 with subtitle and action", () => {
    renderWithRouter(
      <PageHeader
        title="Library"
        subtitle="Every book you own"
        action={<button type="button">Scan</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Library" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
    expect(screen.getByText("Every book you own")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan" })).toBeInTheDocument();
  });
});

describe("§5.2 theme", () => {
  it("§5.2 stores the choice in sd_theme and applies data-theme", async () => {
    renderWithRouter(<ThemeSwitcher />);
    const dark = screen.getByRole("radio", { name: "Candlelight (dark)" });
    expect(dark).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Parchment (light)" }));
    expect(window.localStorage.getItem("sd_theme")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    await userEvent.click(dark);
    expect(window.localStorage.getItem("sd_theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeChoice).toBe("dark");
    expect(dark).toBeChecked();
  });

  it("§5.2 system follows prefers-color-scheme", () => {
    setPrefersDark(true);
    expect(resolveTheme("system")).toBe("dark");
    applyTheme("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    setPrefersDark(false);
    expect(resolveTheme("system")).toBe("light");
  });

  it("§5.2 defaults to Candlelight (dark) when nothing is saved", () => {
    expect(readThemeChoice()).toBe("dark");
    expect(resolveTheme(readThemeChoice())).toBe("dark");
  });

  it("§5.2 ignores invalid stored values", () => {
    window.localStorage.setItem("sd_theme", "sepia");
    expect(readThemeChoice()).toBe("dark");
    setThemeChoice("light");
    expect(readThemeChoice()).toBe("light");
  });

  it("§5.2 picks up a choice made in another tab", async () => {
    renderWithRouter(<ThemeSwitcher />);
    window.localStorage.setItem("sd_theme", "dark");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "sd_theme" }));
    });
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Candlelight (dark)" })).toBeChecked(),
    );
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
