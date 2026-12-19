/** Tale panel and affiliate links on the book page (SPEC.md J9, FR-TALE-05 to 08, FR-AFF-01, 03). */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type { Work } from "../../src/shared/schemas/books.ts";
import type { BookDetail } from "../../src/shared/schemas/library.ts";
import type { Tale } from "../../src/shared/schemas/tales.ts";
import { pickVoice } from "../../src/web/lib/speech.ts";
import { apiError, makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };

const WORK: Work = {
  id: "wrk_01JEXAMPLE0000000000000001",
  title: "Dune",
  subtitle: null,
  authors: ["Frank Herbert"],
  firstPublishYear: 1965,
  cover: null,
  slug: "dune",
  description: null,
  rarity: 0.4,
};

const DETAIL: BookDetail = {
  work: WORK,
  editions: [],
  nearby: null,
  wantedCount: 0,
  myCopies: null,
  myWanted: null,
  taleStatus: null,
  affiliate: null,
};

const TALE: Tale = {
  workId: WORK.id,
  status: "ready",
  hook: "A desert planet holds the universe's most precious spice.",
  facts: [
    "It was first serialised in a magazine. [2]",
    "It began as an article about dunes. [1]",
    "It won a major award. [2]",
  ],
  backstory: "Herbert spent years researching before he wrote the novel.",
  sources: [
    { title: "Open Library", url: "https://openlibrary.org/works/OL1W", licence: "Open Library" },
    {
      title: "Wikipedia: Dune (novel)",
      url: "https://en.wikipedia.org/wiki/Dune_(novel)",
      licence: "CC BY-SA 4.0",
    },
  ],
  generatedAt: "2026-12-18T12:00:00.000Z",
  retryAfter: null,
};

const book = (detail: Partial<BookDetail>) => ({ body: { ...DETAIL, ...detail } });

describe("TalePanel", () => {
  it("FR-TALE-05 shows facts with source links, licences and the AI label to visitors", async () => {
    stubApi(null, (call) =>
      call.path.startsWith(`/books/${WORK.id}/tale`)
        ? { body: TALE }
        : call.path.startsWith(`/books/${WORK.id}`)
          ? book({ taleStatus: "ready" })
          : undefined,
    );
    renderRoute(`/b/${WORK.id}/dune`);
    expect(await screen.findByText(TALE.hook ?? "", {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText("Wikipedia: Dune (novel), CC BY-SA 4.0")).toHaveAttribute(
      "href",
      "https://en.wikipedia.org/wiki/Dune_(novel)",
    );
    expect(screen.getAllByRole("link", { name: "Source 2" })[0]).toHaveAttribute(
      "href",
      "#tale-source-2",
    );
    expect(
      screen.getByText("Written by AI from the sources below. It may contain mistakes."),
    ).toBeInTheDocument();
    // FR-TALE-06: no Listen button when the browser has no speech synthesis.
    expect(screen.queryByRole("button", { name: "Listen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hear its tale" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Report a problem" })).toBeNull();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-TALE-06 Listen reads aloud at 0.95 and reports its pressed state", async () => {
    const spoken: SpeechSynthesisUtterance[] = [];
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        rate = 1;
        lang = "";
        voice: unknown = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(readonly text: string) {}
      },
    );
    vi.stubGlobal("speechSynthesis", {
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: () => [{ lang: "en-US" }, { lang: "en-CA" }],
      speak: (utterance: SpeechSynthesisUtterance) => spoken.push(utterance),
    });
    stubApi(makeMe(), (call) =>
      call.path.startsWith(`/books/${WORK.id}/tale`)
        ? { body: TALE }
        : call.path.startsWith(`/books/${WORK.id}`)
          ? book({ taleStatus: "ready" })
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/b/${WORK.id}/dune`);
    const listen = await screen.findByRole("button", { name: "Listen" }, WAIT);
    expect(listen).toHaveAttribute("aria-pressed", "false");
    await user.click(listen);
    expect(listen).toHaveAttribute("aria-pressed", "true");
    expect(spoken[0]?.rate).toBe(0.95);
    expect(spoken[0]?.lang).toBe("en-CA");
    expect(spoken[0]?.text).not.toContain("[2]");
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("FR-TALE-06 prefers en-CA, then en-GB, then en-US voices", () => {
    const voice = (lang: string) => ({ lang }) as SpeechSynthesisVoice;
    expect(pickVoice([voice("en-US"), voice("en-GB")])?.lang).toBe("en-GB");
    expect(pickVoice([voice("fr-CA"), voice("en-US")])?.lang).toBe("en-US");
    expect(pickVoice([voice("fr-FR")])).toBeNull();
  });

  it("J9 FR-TALE-07 a member asks for a Tale and sees the scribe at work", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.method === "POST" && call.path === `/books/${WORK.id}/tale`
        ? {
            status: 202,
            body: {
              ...TALE,
              status: "generating",
              hook: null,
              facts: [],
              backstory: null,
              sources: [],
            },
          }
        : call.path === `/books/${WORK.id}/tale`
          ? {
              body: {
                ...TALE,
                status: "generating",
                hook: null,
                facts: [],
                backstory: null,
                sources: [],
              },
            }
          : call.path.startsWith(`/books/${WORK.id}`)
            ? book({})
            : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/b/${WORK.id}/dune`);
    await user.click(await screen.findByRole("button", { name: "Hear its tale" }, WAIT));
    expect(await screen.findByText("The scribe is writing…", {}, WAIT)).toBeInTheDocument();
    expect(api.find("POST", `/books/${WORK.id}/tale`)).toHaveLength(1);
  });

  it("SPEC-1.0.8 FR-TALE-03 a member reports a problem with a Tale", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.method === "POST" && call.path === `/books/${WORK.id}/tale/report`
        ? { status: 202 }
        : call.path.startsWith(`/books/${WORK.id}/tale`)
          ? { body: TALE }
          : call.path.startsWith(`/books/${WORK.id}`)
            ? book({ taleStatus: "ready" })
            : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/b/${WORK.id}/dune`);
    await user.click(await screen.findByRole("button", { name: "Report a problem" }, WAIT));
    const dialog = await screen.findByRole("dialog", {}, WAIT);
    // Tale reasons only.
    expect(within(dialog).queryByRole("radio", { name: "Spam" })).toBeNull();
    await user.click(within(dialog).getByRole("radio", { name: "Gives away the plot" }));
    await user.click(within(dialog).getByRole("button", { name: "Send report" }));
    await waitFor(
      () => expect(api.find("POST", `/books/${WORK.id}/tale/report`)).toHaveLength(1),
      WAIT,
    );
    expect(api.find("POST", `/books/${WORK.id}/tale/report`)[0]?.body).toEqual({
      reason: "spoiler",
    });
  });

  it("FR-TALE-08 an exhausted AI budget shows the quill message", async () => {
    stubApi(makeMe(), (call) =>
      call.method === "POST" && call.path === `/books/${WORK.id}/tale`
        ? apiError(503, "AI_BUDGET_EXHAUSTED", "Out of budget.")
        : call.path.startsWith(`/books/${WORK.id}`)
          ? book({})
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/b/${WORK.id}/dune`);
    await user.click(await screen.findByRole("button", { name: "Hear its tale" }, WAIT));
    expect(
      await screen.findByText(
        "The scribe has set down the quill for today. Check back tomorrow.",
        {},
        WAIT,
      ),
    ).toBeInTheDocument();
  });
});

describe("AffiliateLinks", () => {
  it("FR-AFF-01 FR-AFF-03 shows retailer links with the disclosure and sponsored rel", async () => {
    stubApi(makeMe(), (call) =>
      call.path.startsWith(`/books/${WORK.id}/tale`)
        ? apiError(404, "TALE_NOT_FOUND", "No tale.")
        : call.path.startsWith(`/books/${WORK.id}`)
          ? book({
              nearby: { listingCount: 0, radiusKm: 25, fromPriceCents: null },
              affiliate: [{ retailer: "indigo", label: "Indigo", href: `/go/indigo/${WORK.id}` }],
            })
          : undefined,
    );
    renderRoute(`/b/${WORK.id}/dune`);
    const link = await screen.findByRole("link", { name: "Indigo (opens retailer site)" }, WAIT);
    expect(link).toHaveAttribute("href", `/go/indigo/${WORK.id}`);
    expect(link).toHaveAttribute("rel", "sponsored nofollow noopener");
    const section = link.closest("div") as HTMLElement;
    expect(
      within(section.parentElement as HTMLElement).getByText(
        "Shelfdom may earn a commission from these links.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("main")).toBeInTheDocument());
  });
});
