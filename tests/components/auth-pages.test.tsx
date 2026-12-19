/**
 * Sign-in, onboarding and route-guard screens (SPEC.md §2.1, §2.3.1, §2.3.2,
 * §2.6, E-1.1 to E-1.10, FR-AUTH-06, FR-ONB-01 to 06).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { apiError, makeMe, PENDING_ME, stubApi, stubTurnstile } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

beforeEach(() => stubTurnstile());
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("§2.3.1 /login", () => {
  it("FR-AUTH-01 offers Google (carrying next) and an email link form", async () => {
    stubApi(null);
    const { container } = renderRoute("/login?next=%2Fwanted");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Welcome to Shelfdom" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue with Google" })).toHaveAttribute(
      "href",
      "/api/v1/auth/google/start?next=%2Fwanted",
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeEnabled(),
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("§2.6 validates the email, then sends the link with the Turnstile token and next", async () => {
    const api = stubApi(null, (call) =>
      call.path === "/auth/magic-link" ? { status: 202, body: { sent: true } } : undefined,
    );
    renderRoute("/login?next=%2Fwanted");
    const button = await screen.findByRole("button", { name: "Email me a sign-in link" });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.type(screen.getByLabelText(/Email address/), "not-an-email");
    await userEvent.click(button);
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText(/Email address/));
    await userEvent.type(screen.getByLabelText(/Email address/), " Ada@Example.com ");
    await userEvent.click(button);
    expect(await screen.findByRole("heading", { name: "Check your inbox" })).toBeInTheDocument();
    expect(screen.getByText(/ada@example.com can receive email/)).toBeInTheDocument();
    expect(api.find("POST", "/auth/magic-link")[0]?.body).toEqual({
      email: "ada@example.com",
      turnstileToken: "turnstile-test-token",
      next: "/wanted",
    });
    await userEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.getByLabelText(/Email address/)).toHaveValue("");
  });

  it("E-1.10 too many requests shows the inbox hint", async () => {
    stubApi(null, (call) =>
      call.path === "/auth/magic-link"
        ? apiError(429, "RATE_LIMITED", "Slow down a little and try again in a moment.")
        : undefined,
    );
    renderRoute("/login");
    const button = await screen.findByRole("button", { name: "Email me a sign-in link" });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.type(screen.getByLabelText(/Email address/), "ada@example.com");
    await userEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your inbox, or try again in a few minutes.",
    );
  });

  it("§2.1 a signed-in member is sent to `next`; a pending user to onboarding", async () => {
    stubApi(makeMe());
    const member = renderRoute("/login?next=%2Fhome");
    await waitFor(() => expect(member.router.state.location.pathname).toBe("/home"));
    member.unmount();
    vi.restoreAllMocks();
    stubApi(PENDING_ME);
    const pending = renderRoute("/login");
    await waitFor(() => expect(pending.router.state.location.pathname).toBe("/onboarding"));
  });

  it("§6.5 an unsafe next is ignored", async () => {
    stubApi(null);
    renderRoute("/login?next=%2F%2Fevil.example");
    expect(await screen.findByRole("link", { name: "Continue with Google" })).toHaveAttribute(
      "href",
      "/api/v1/auth/google/start",
    );
  });
});

describe("FR-AUTH-06 /auth/verify", () => {
  const TOKEN = "A".repeat(43);

  it("E-1.2 strips the fragment at once and signs in only after a tap", async () => {
    window.history.replaceState(null, "", `/auth/verify#token=${TOKEN}&next=%2Fwanted`);
    const api = stubApi(null, (call) =>
      call.path === "/auth/magic-link/verify"
        ? { body: { user: makeMe(), next: "/home" } }
        : undefined,
    );
    const { router } = renderRoute("/auth/verify");
    const button = await screen.findByRole("button", { name: "Sign in" });
    expect(window.location.hash).toBe("");
    expect(api.find("POST", "/auth/magic-link/verify")).toHaveLength(0);
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe("/wanted"));
    expect(api.find("POST", "/auth/magic-link/verify")[0]?.body).toEqual({ token: TOKEN });
  });

  it("E-1.9 a pending user always lands on onboarding", async () => {
    window.history.replaceState(null, "", `/auth/verify#token=${TOKEN}&next=%2Fwanted`);
    stubApi(null, (call) =>
      call.path === "/auth/magic-link/verify"
        ? { body: { user: PENDING_ME, next: "/onboarding" } }
        : undefined,
    );
    const { router } = renderRoute("/auth/verify");
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/onboarding"));
  });

  it("E-1.1 an expired or used link offers a new one", async () => {
    window.history.replaceState(null, "", `/auth/verify#token=${TOKEN}`);
    stubApi(null, (call) =>
      call.path === "/auth/magic-link/verify"
        ? apiError(400, "TOKEN_INVALID", "This sign-in link has expired or was already used.")
        : undefined,
    );
    renderRoute("/auth/verify");
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "This link has expired" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("E-1.1 a missing token shows the expired state", async () => {
    stubApi(null);
    renderRoute("/auth/verify");
    expect(
      await screen.findByRole("heading", { name: "This link has expired" }),
    ).toBeInTheDocument();
  });

  it("§4.6 other failures show the server message and keep the button", async () => {
    window.history.replaceState(null, "", `/auth/verify#token=${TOKEN}`);
    stubApi(null, (call) =>
      call.path === "/auth/magic-link/verify"
        ? apiError(429, "RATE_LIMITED", "Slow down a little and try again in a moment.")
        : undefined,
    );
    renderRoute("/auth/verify");
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Slow down a little");
  });
});

describe("E-1.3 /auth/error", () => {
  it("E-1.3 explains an unverified Google email", async () => {
    stubApi(null);
    renderRoute("/auth/error?reason=email_unverified");
    expect(
      await screen.findByRole("heading", { name: "Please verify your Google email first" }),
    ).toBeInTheDocument();
  });

  it("§4.7.3 explains a failed Google sign-in", async () => {
    stubApi(null);
    renderRoute("/auth/error?reason=oauth_failed");
    expect(
      await screen.findByRole("heading", { name: "We couldn't sign you in with Google" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  });
});

describe("§2.3.2 /onboarding", () => {
  function onboardingApi(onSubmit: (body: unknown) => { status?: number; body?: unknown }) {
    return stubApi(PENDING_ME, (call) => {
      if (call.path.startsWith("/me/handle-available")) {
        const handle = new URLSearchParams(call.path.split("?")[1]).get("handle") ?? "";
        return {
          body: {
            available: handle !== "taken_name",
            suggestions: ["ada_reads", "adalovelace", "ada_l"],
          },
        };
      }
      if (call.path.startsWith("/geo/fsa/")) {
        return {
          body: {
            fsa: "M5V",
            areaLabel: "Downtown Toronto (CN Tower) area",
            province: "ON",
            quebec: false,
          },
        };
      }
      if (call.path === "/me/onboarding") return onSubmit(call.body);
      return undefined;
    });
  }

  async function fillForm() {
    await userEvent.type(await screen.findByLabelText(/Display name/), "Ada Lovelace");
    await userEvent.tab();
    await waitFor(() => expect(screen.getByLabelText(/^Handle/)).toHaveValue("ada_lovelace"));
    await userEvent.type(screen.getByLabelText(/Postal code/), "m5v 2t6");
    await userEvent.tab();
    expect(
      await screen.findByText("You'll appear as being in the Downtown Toronto (CN Tower) area."),
    ).toBeInTheDocument();
  }

  it("FR-ONB-06 derives the handle and suggestions from the display name", async () => {
    onboardingApi(() => ({ body: makeMe() }));
    const { container } = renderRoute("/onboarding");
    await fillForm();
    expect(screen.getByText("@ada_lovelace is available.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use @adalovelace" }));
    expect(screen.getByLabelText(/^Handle/)).toHaveValue("adalovelace");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("E-1.8 the 18+ and Terms boxes are required", async () => {
    const api = onboardingApi(() => ({ body: makeMe() }));
    renderRoute("/onboarding");
    await fillForm();
    await userEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    expect(await screen.findByText("Shelfdom is for adults 18 and older.")).toBeInTheDocument();
    expect(screen.getByText("Please accept the Terms and Privacy Policy.")).toBeInTheDocument();
    expect(api.find("POST", "/me/onboarding")).toHaveLength(0);
  });

  it("FR-ONB-01 submits with the legal versions from config and goes home", async () => {
    const api = onboardingApi(() => ({ body: makeMe() }));
    const { router } = renderRoute("/onboarding");
    await fillForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "I'm 18 or older" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /I accept the Terms/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /occasional news/ }));
    await userEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/home"));
    expect(api.find("POST", "/me/onboarding")[0]?.body).toEqual({
      displayName: "Ada Lovelace",
      handle: "ada_lovelace",
      postalCode: "M5V 2T6",
      ageAttested: true,
      acceptTerms: true,
      marketingOptIn: true,
      termsVersion: "2026-12-01",
      privacyVersion: "2026-12-01",
    });
  });

  it("E-1.7 a taken handle shows the server's suggestions", async () => {
    onboardingApi(() =>
      apiError(409, "HANDLE_TAKEN", "That handle is taken. Try one of these:", {
        suggestions: ["ada_books", "ada_123"],
      }),
    );
    renderRoute("/onboarding");
    await fillForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "I'm 18 or older" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /I accept the Terms/ }));
    await userEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    expect(await screen.findByRole("button", { name: "Use @ada_books" })).toBeInTheDocument();
    expect(screen.getByText("That handle is taken. Try one of these:")).toBeInTheDocument();
  });

  it("E-1.6 a Quebec postal code leads to the waitlist", async () => {
    onboardingApi(() =>
      apiError(403, "REGION_NOT_AVAILABLE", "Shelfdom isn't available in your region yet."),
    );
    const { router } = renderRoute("/onboarding");
    await fillForm();
    await userEvent.click(screen.getByRole("checkbox", { name: "I'm 18 or older" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /I accept the Terms/ }));
    await userEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/onboarding/quebec"));
    await screen.findByRole("heading", { name: "Shelfdom is coming to Quebec" });
    expect(await screen.findByLabelText(/Postal code/)).toHaveValue("M5V 2T6");
  });

  it("E-1.5 an unknown FSA shows the postal code message inline", async () => {
    stubApi(PENDING_ME, (call) =>
      call.path.startsWith("/geo/fsa/")
        ? apiError(404, "FSA_NOT_FOUND", "We don't recognize that postal code.")
        : undefined,
    );
    renderRoute("/onboarding");
    await userEvent.type(await screen.findByLabelText(/Postal code/), "M0A");
    await userEvent.tab();
    expect(await screen.findByText(/Enter a valid Canadian postal code/)).toBeInTheDocument();
  });
});

describe("E-1.6 /onboarding/quebec", () => {
  it("E-1.6 joins the waitlist only with consent", async () => {
    const api = stubApi(PENDING_ME, (call) =>
      call.path === "/me/waitlist" ? { status: 201, body: { joined: true } } : undefined,
    );
    renderRoute("/onboarding/quebec");
    const submit = await screen.findByRole("button", { name: "Join the waitlist" });
    await userEvent.type(screen.getByLabelText(/Postal code/), "H2X 1Y4");
    expect(submit).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /Email me once/ }));
    await userEvent.click(submit);
    expect(await screen.findByRole("heading", { name: "You're on the list" })).toBeInTheDocument();
    expect(api.find("POST", "/me/waitlist")[0]?.body).toEqual({
      postalCode: "H2X 1Y4",
      consent: true,
    });
  });
});

describe("§2.1 redirect rules", () => {
  it("§2.1 rule 1 a visitor opening a member route goes to /login?next=", async () => {
    stubApi(null);
    const { router } = renderRoute("/settings/profile");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toBe("?next=%2Fsettings%2Fprofile");
  });

  it("§2.1 rule 2 a pending user opening a member route goes to /onboarding", async () => {
    stubApi(PENDING_ME);
    const { router } = renderRoute("/home");
    await waitFor(() => expect(router.state.location.pathname).toBe("/onboarding"));
  });

  it("§2.1 rule 3 a suspended member sees the notice with links to data and security", async () => {
    stubApi(makeMe({ status: "suspended" }));
    renderRoute("/home");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Your account is suspended" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Security settings" })).toHaveAttribute(
      "href",
      "/settings/security",
    );
    expect(screen.getByRole("link", { name: "Your data" })).toHaveAttribute(
      "href",
      "/settings/data",
    );
  });

  it("§2.1 an onboarded member opening onboarding goes home and sees the welcome state", async () => {
    // An empty library and no unfinished scans: the first-visit welcome (§5.6).
    stubApi(makeMe(), (call) =>
      call.path.startsWith("/library?") || call.path.startsWith("/scans?")
        ? { body: { items: [], nextCursor: null } }
        : undefined,
    );
    const { router } = renderRoute("/onboarding");
    await waitFor(() => expect(router.state.location.pathname).toBe("/home"));
    expect(
      await screen.findByRole("heading", { name: "Welcome to Shelfdom. Let's fill your shelves." }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Scan your first shelf" })).toHaveAttribute(
      "href",
      "/scan",
    );
  });

  it("§2.1 a signed-in member is redirected from the landing page", async () => {
    stubApi(makeMe());
    const { router } = renderRoute("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/home"));
  });

  it("§5.6 a session lookup failure offers a retry", async () => {
    stubApi(null, (call) =>
      call.path === "/auth/session"
        ? apiError(500, "INTERNAL", "Something went wrong.")
        : undefined,
    );
    renderRoute("/home");
    expect(
      await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 }),
    ).toBeInTheDocument();
  }, 15_000);
});
