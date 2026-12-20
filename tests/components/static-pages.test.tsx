/**
 * Static public pages (SPEC.md §2.1, §7.1) and the Markdown subset they use.
 * The legal drafts (`docs/legal/*.md`) render exactly as the lawyer reviews them.
 */
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { Markdown, parseMarkdown } from "../../src/web/components/ui/markdown.tsx";
import { fillPlaceholders } from "../../src/web/lib/site.ts";
import { renderRoute, renderWithRouter } from "./render.tsx";

const PAGES = [
  ["/how-it-works", "How Shelfdom works"],
  ["/safety", "Meetup safety guide"],
  ["/about", "About Shelfdom"],
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
  ["/guidelines", "Community guidelines"],
  ["/contact", "Contact us"],
] as const;

describe("§2.1 static public pages", () => {
  it.each(PAGES)(
    "%s renders its H1, title and filled placeholders with no axe violations",
    async (path, heading) => {
      const { container } = renderRoute(path);
      expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeInTheDocument();
      await waitFor(() => expect(document.title).toBe(`${heading} · Shelfdom`));
      expect(container.textContent).not.toMatch(/\{\{[A-Z_]+\}\}/);
      expect(await axe(container)).toHaveNoViolations();
    },
  );

  it("§6.11.2 the privacy policy names the privacy contact and the OPC", async () => {
    renderRoute("/privacy");
    expect(await screen.findByText(/privacy@localhost:5173/, { selector: "strong" })).toBeVisible();
    expect(screen.getByText("Version 2026-12-01")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Office of the Privacy Commissioner of Canada" }),
    ).toHaveAttribute("href", "https://www.priv.gc.ca");
  });

  it("FR-SAFE-04 the safety guide mentions safe exchange zones and links the guidelines", async () => {
    renderRoute("/safety");
    expect(await screen.findByText(/safe exchange zone/)).toBeVisible();
    expect(screen.getByRole("link", { name: "community guidelines" })).toHaveAttribute(
      "href",
      "/guidelines",
    );
  });
});

describe("Markdown subset", () => {
  it("parses headings, paragraphs, both list kinds and continuation lines", () => {
    expect(
      parseMarkdown("# Title\n\nOne\ntwo\n\n- a\n  more\n- b\n1. first\n2. second\n## Next"),
    ).toEqual([
      { kind: "heading", level: 1, text: "Title" },
      { kind: "paragraph", text: "One two" },
      { kind: "list", ordered: false, items: ["a more", "b"] },
      { kind: "list", ordered: true, items: ["first", "second"] },
      { kind: "heading", level: 2, text: "Next" },
    ]);
  });

  it("renders bold, internal and external links, and never parses HTML", () => {
    renderWithRouter(
      <Markdown
        source={
          "See **this** and [safety](/safety) or [OPC](https://www.priv.gc.ca). <img src=x onerror=alert(1)>"
        }
      />,
    );
    expect(screen.getByText("this").tagName).toBe("STRONG");
    expect(screen.getByRole("link", { name: "safety" })).toHaveAttribute("href", "/safety");
    expect(screen.getByRole("link", { name: "OPC" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
  });

  it("fills known placeholders and leaves unknown ones", () => {
    const site = {
      appDomain: "shelfdom.ca",
      mailingAddress: "PO Box 1",
      termsVersion: "2027-01-01",
      privacyVersion: "2027-01-02",
    };
    expect(
      fillPlaceholders(
        "{{APP_DOMAIN}} {{CONTACT_MAILING_ADDRESS}} {{LEGAL_TERMS_VERSION}} {{LEGAL_PRIVACY_VERSION}} {{OTHER}}",
        site,
      ),
    ).toBe("shelfdom.ca PO Box 1 2027-01-01 2027-01-02 {{OTHER}}");
  });
});
