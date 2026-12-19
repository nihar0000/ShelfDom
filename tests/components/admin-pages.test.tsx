/** Admin screens (SPEC.md §2.1 rule 4, FR-ADMIN-01, FR-ADMIN-02, FR-TALE-03). */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import type {
  AdminMetrics,
  AdminUser,
  ReportAdmin,
  ReportDetail,
} from "../../src/shared/schemas/admin.ts";
import { makeMe, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const WAIT = { timeout: 5000 };
const ADMIN = makeMe({ role: "admin" });
const SELLER = {
  id: "usr_01JEXAMPLE0000000000000002",
  handle: "seller_sam",
  displayName: "Sam",
  areaLabel: null,
  memberSince: "2026-12-01T00:00:00.000Z",
  avatar: { kind: "crest" as const, crestSeed: 1, photoUrl: null },
  rating: { average: null, count: 0 },
  tradesCompleted: 0,
  crestTier: null,
};
const REPORT: ReportAdmin = {
  id: "rpt_01JEXAMPLE0000000000000001",
  targetType: "message",
  targetId: "msg_01JEXAMPLE0000000000000001",
  targetUser: SELLER,
  reporter: { ...SELLER, id: ADMIN.id, handle: "ada_reads", displayName: "Ada" },
  reason: "scam_or_fraud",
  details: "Asked for a gift card.",
  status: "open",
  resolution: null,
  resolutionNote: null,
  createdAt: "2026-12-18T12:00:00.000Z",
  resolvedAt: null,
};
const DETAIL: ReportDetail = {
  ...REPORT,
  target: {
    kind: "message",
    conversationId: "cnv_01JEXAMPLE0000000000000001",
    body: "Pay by gift card",
  },
  context: [
    {
      id: "msg_0",
      senderHandle: "ada_reads",
      kind: "text",
      body: "Hi",
      createdAt: REPORT.createdAt,
      reported: false,
    },
    {
      id: REPORT.targetId,
      senderHandle: "seller_sam",
      kind: "text",
      body: "Pay by gift card",
      createdAt: REPORT.createdAt,
      reported: true,
    },
  ],
};
const METRICS: AdminMetrics = {
  members: { total: 42, activeToday: 7, active7d: 20 },
  listingsActive: 15,
  offersToday: 3,
  tradesCompleted7d: 2,
  reportsOpen: 1,
  ai: { requestsToday: 12, budget: 200 },
  email: { sentToday: 5, budget: 90 },
  generatedAt: "2026-12-19T12:00:00.000Z",
};

describe("Admin area", () => {
  it("§2.1 rule 4 members and visitors get the 404 page", async () => {
    stubApi(makeMe());
    renderRoute("/admin");
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "This page has wandered off the shelf" },
        WAIT,
      ),
    ).toBeInTheDocument();
  });

  it("§2.1 rule 4 a signed-out visitor also gets the 404 page, not the sign-in page", async () => {
    stubApi(null);
    const { router } = renderRoute("/admin/reports");
    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: "This page has wandered off the shelf" },
        WAIT,
      ),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/reports");
  });

  it("FR-ADMIN-01 shows metrics and budgets", async () => {
    stubApi(ADMIN, (call) => (call.path === "/admin/metrics" ? { body: METRICS } : undefined));
    renderRoute("/admin");
    expect(await screen.findByText("12 / 200", {}, WAIT)).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-ADMIN-02 the queue opens a report; warning needs the member-facing text", async () => {
    const api = stubApi(ADMIN, (call) => {
      if (call.path.startsWith("/admin/reports?"))
        return { body: { items: [REPORT], nextCursor: null } };
      if (call.method === "GET" && call.path === `/admin/reports/${REPORT.id}`)
        return { body: DETAIL };
      if (call.method === "POST")
        return { body: { ...REPORT, status: "actioned", resolution: "user_warned" } };
      return undefined;
    });
    const user = userEvent.setup();
    const { router } = renderRoute("/admin/reports");
    await user.click(await screen.findByRole("link", { name: /Scam or fraud/ }, WAIT));
    expect(await screen.findByText("Asked for a gift card.", {}, WAIT)).toBeInTheDocument();
    const conversation = screen.getByRole("heading", { name: "Conversation" }).closest("section");
    expect(within(conversation as HTMLElement).getByText(/reported/)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Warn the member" }));
    await user.type(screen.getByLabelText(/Note/), "First warning");
    await user.type(screen.getByLabelText(/Warning the member will see/), "Be polite.");
    await user.click(screen.getByRole("button", { name: "Resolve report" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/reports"), WAIT);
    expect(api.find("POST", `/admin/reports/${REPORT.id}/resolve`)[0]?.body).toEqual({
      resolution: "user_warned",
      note: "First warning",
      warningText: "Be polite.",
    });
  });

  it("FR-TALE-03 a Tale report offers clearing the Tale, not warning anyone", async () => {
    stubApi(ADMIN, (call) =>
      call.path === `/admin/reports/${REPORT.id}`
        ? {
            body: {
              ...DETAIL,
              targetType: "tale",
              targetUser: null,
              target: {
                kind: "tale",
                workId: "wrk_01JEXAMPLE0000000000000001",
                title: "Dune",
                hook: "A hook.",
                backstory: null,
                reportCount: 2,
              },
              context: null,
            },
          }
        : undefined,
    );
    renderRoute(`/admin/reports/${REPORT.id}`);
    expect(
      await screen.findByRole("radio", { name: "Clear the Tale so it's written again" }, WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Warn the member" })).toBeNull();
    expect(screen.getByText("Reports about this Tale: 2")).toBeInTheDocument();
  });

  it("FR-ADMIN-02 suspends a member with a reason", async () => {
    const view: AdminUser = {
      user: { ...SELLER, status: "active", role: "member", suspendedReason: null },
      counts: { copies: 4, listings: 2, trades: 1, reportsAgainst: 1 },
      recentReports: [REPORT],
    };
    const api = stubApi(ADMIN, (call) =>
      call.path === `/admin/users/${SELLER.id}`
        ? { body: view }
        : call.method === "POST"
          ? { body: { suspended: true } }
          : undefined,
    );
    const user = userEvent.setup();
    renderRoute(`/admin/users/${SELLER.id}`);
    const button = await screen.findByRole("button", { name: "Suspend" }, WAIT);
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason for suspension/), "Repeated scams");
    await user.click(button);
    await waitFor(
      () =>
        expect(api.find("POST", `/admin/users/${SELLER.id}/suspend`)[0]?.body).toEqual({
          reason: "Repeated scams",
        }),
      WAIT,
    );
  });
});
