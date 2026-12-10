/**
 * Settings screens, header menu, M2 UI primitives, crest art and the API client
 * (SPEC.md §2.1, §2.3.2, §4.6, §5.3, §5.5, FR-PROF-02 to 07, FR-AUTH-07).
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { CrestAvatar } from "../../src/web/components/domain/crest-avatar.tsx";
import { Avatar } from "../../src/web/components/ui/avatar.tsx";
import { DropdownMenu, DropdownMenuItem } from "../../src/web/components/ui/dropdown-menu.tsx";
import { Field } from "../../src/web/components/ui/field.tsx";
import { RadioGroup } from "../../src/web/components/ui/radio-group.tsx";
import { Select } from "../../src/web/components/ui/select.tsx";
import { Tabs } from "../../src/web/components/ui/tabs.tsx";
import { ApiError, api, isApiError } from "../../src/web/lib/api.ts";
import {
  CHARGES,
  crestDesign,
  DIVISIONS,
  mulberry32,
  newCrestSeed,
} from "../../src/web/lib/crest-art.ts";
import { safeNext } from "../../src/web/lib/next-path.ts";
import { apiError, makeMe, PENDING_ME, stubApi } from "./api-stub.ts";
import { renderRoute } from "./render.tsx";

afterEach(() => vi.restoreAllMocks());

describe("§2.1 /settings", () => {
  it("§2.1 a member sees profile, location and security", async () => {
    stubApi(makeMe());
    renderRoute("/settings");
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    for (const name of [/Profile/, /Location/, /Security/])
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    // jsdom applies no CSS, so the rail and bottom tabs (one per breakpoint) both render; check the page content.
    expect(await axe(screen.getByRole("main"))).toHaveNoViolations();
  });

  it("FR-AUTH-10 a pending user sees only security", async () => {
    stubApi(PENDING_ME);
    renderRoute("/settings");
    expect(await screen.findByRole("link", { name: /Security/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Profile/ })).toBeNull();
  });
});

describe("FR-PROF /settings/profile", () => {
  it("FR-PROF-05 FR-PROF-07 sends only changed fields, including a re-rolled crest", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.path === "/me" && call.method === "PATCH"
        ? { body: makeMe({ bio: "Reads everything." }) }
        : undefined,
    );
    const { container } = renderRoute("/settings/profile");
    const bio = await screen.findByLabelText(/^Bio/);
    const preview = () =>
      [...container.querySelectorAll("main svg[data-charge]")].at(-1)?.outerHTML;
    const before = preview();
    await userEvent.type(bio, "Reads everything.");
    await userEvent.click(screen.getByRole("button", { name: "Re-roll crest" }));
    await waitFor(() => expect(preview()).not.toBe(before));
    await userEvent.click(screen.getByRole("radio", { name: "Everyone" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.find("PATCH", "/me")).toHaveLength(1));
    const body = api.find("PATCH", "/me")[0]?.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["bio", "crestSeed", "profileVisibility"]);
    expect(body.bio).toBe("Reads everything.");
    expect(body.profileVisibility).toBe("public");
    expect(await screen.findByText("Changes saved")).toBeInTheDocument();
  });

  it("FR-PROF-06 the handle is locked during the cooldown", async () => {
    stubApi(makeMe({ handleChangeAvailableAt: "2027-01-06T15:00:00.000Z" }));
    renderRoute("/settings/profile");
    expect(await screen.findByLabelText(/^Handle/)).toBeDisabled();
    expect(
      screen.getByText(/You can change your handle again on January 6, 2027/),
    ).toBeInTheDocument();
  });

  it("E-1.7 a taken handle shows suggestions", async () => {
    stubApi(makeMe(), (call) =>
      call.method === "PATCH"
        ? apiError(409, "HANDLE_TAKEN", "That handle is taken. Try one of these:", {
            suggestions: ["ada_two"],
          })
        : undefined,
    );
    renderRoute("/settings/profile");
    const handle = await screen.findByLabelText(/^Handle/);
    await userEvent.clear(handle);
    await userEvent.type(handle, "someone");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use @ada_two" }));
    expect(handle).toHaveValue("ada_two");
  });
});

describe("§2.6 /settings/location", () => {
  it("§2.6 checks the postal code format before saving", async () => {
    const api = stubApi(makeMe());
    renderRoute("/settings/location");
    expect(
      await screen.findByText("You're shown as being in the Downtown Toronto (CN Tower) area."),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/New postal code/), "12345");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Enter a valid Canadian postal code, like M1B 2K3."),
    ).toBeInTheDocument();
    expect(api.find("PATCH", "/me")).toHaveLength(0);
  });

  it("§4.7.4 saves a new postal code and radius; server errors show inline", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.method === "PATCH"
        ? apiError(403, "REGION_NOT_AVAILABLE", "Shelfdom isn't available in your region yet.")
        : undefined,
    );
    renderRoute("/settings/location");
    await userEvent.type(await screen.findByLabelText(/New postal code/), "H2X");
    await userEvent.click(screen.getByRole("combobox", { name: /Default distance/ }));
    await userEvent.click(await screen.findByRole("option", { name: "50 km" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Shelfdom isn't available in your region yet."),
    ).toBeInTheDocument();
    expect(api.find("PATCH", "/me")[0]?.body).toEqual({ postalCode: "H2X", defaultRadiusKm: 50 });
  });
});

describe("FR-AUTH-07 sign out", () => {
  it("FR-AUTH-07 sign out everywhere calls logout-all and returns to the front page", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.path === "/auth/logout-all" ? { status: 204 } : undefined,
    );
    const { router } = renderRoute("/settings/security");
    await userEvent.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(api.find("POST", "/auth/logout-all")).toHaveLength(1);
  });

  it("§5.4 the header avatar menu links to settings and signs out", async () => {
    const api = stubApi(makeMe(), (call) =>
      call.path === "/auth/logout" ? { status: 204 } : undefined,
    );
    const { router } = renderRoute("/home");
    await userEvent.click(await screen.findByRole("button", { name: "Account menu" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Signed in as @ada_reads")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(api.find("POST", "/auth/logout")).toHaveLength(1);
  });
});

describe("§5.5 M2 primitives", () => {
  it("§5.5 Tabs switch panels with the arrow keys", async () => {
    render(
      <Tabs
        label="Offers"
        items={[
          { value: "a", label: "Needs your reply", content: <p>Panel A</p> },
          { value: "b", label: "Sent", content: <p>Panel B</p> },
        ]}
      />,
    );
    expect(screen.getByRole("tablist", { name: "Offers" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Needs your reply" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Sent" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Panel B")).toBeVisible();
  });

  it("§5.5 RadioGroup is a labelled fieldset with descriptions", async () => {
    const onChange = vi.fn();
    render(
      <RadioGroup
        legend="Visibility"
        onValueChange={onChange}
        options={[
          { value: "x", label: "Everyone", description: "Anyone" },
          { value: "y", label: "Only me" },
        ]}
      />,
    );
    expect(screen.getByRole("group", { name: "Visibility" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Only me" }));
    expect(onChange).toHaveBeenCalledWith("y");
    expect(screen.getByRole("radio", { name: "Everyone" })).toHaveAccessibleDescription("Anyone");
  });

  it("§5.5 Select is labelled by its Field and picks an option", async () => {
    const onChange = vi.fn();
    render(
      <Field label="Distance">
        {(control) => (
          <Select
            {...control}
            value="5"
            onValueChange={onChange}
            options={[
              { value: "5", label: "5 km" },
              { value: "10", label: "10 km" },
            ]}
          />
        )}
      </Field>,
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Distance" }));
    await userEvent.click(await screen.findByRole("option", { name: "10 km" }));
    expect(onChange).toHaveBeenCalledWith("10");
  });

  it("§5.5 DropdownMenu opens from its trigger and runs items", async () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu trigger={<button type="button">Open</button>}>
        <DropdownMenuItem onSelect={onSelect}>Do it</DropdownMenuItem>
      </DropdownMenu>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Do it" }));
    expect(onSelect).toHaveBeenCalled();
  });

  it("§5.5 Avatar shows the opted-in photo, falling back to the crest", () => {
    const { rerender } = render(
      <Avatar
        avatar={{ kind: "photo", crestSeed: 1, photoUrl: "https://lh3.googleusercontent.com/a/p" }}
        displayName="Ada"
      />,
    );
    const img = screen.getByRole("img", { name: "Ada's crest" });
    expect(img.tagName).toBe("IMG");
    img.dispatchEvent(new Event("error"));
    rerender(<Avatar avatar={{ kind: "crest", crestSeed: 1, photoUrl: null }} displayName="Ada" />);
    expect(screen.getByRole("img", { name: "Ada's crest" }).tagName.toLowerCase()).toBe("svg");
  });
});

describe("§5.3 crest art", () => {
  it("§5.3 mulberry32 is deterministic", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(values);
    for (const value of values) expect(value).toBeGreaterThanOrEqual(0);
    expect(mulberry32(43)()).not.toBe(values[0]);
  });

  it("§5.3 the same seed always draws the same crest, and seeds cover every division and charge", () => {
    expect(crestDesign(123)).toEqual(crestDesign(123));
    const divisions = new Set<string>();
    const charges = new Set<string>();
    for (let seed = 0; seed < 400; seed += 1) {
      const design = crestDesign(seed);
      divisions.add(design.division);
      charges.add(design.charge);
      if (design.division !== "none") expect(design.second).not.toBe(design.field);
    }
    expect(divisions.size).toBe(DIVISIONS.length);
    expect(charges.size).toBe(CHARGES.length);
  });

  it("§5.3 re-roll seeds are unsigned 32-bit; crests are labelled or decorative", () => {
    const seed = newCrestSeed();
    expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
    const { container, rerender } = render(<CrestAvatar seed={7} label="Ada's crest" />);
    expect(screen.getByRole("img", { name: "Ada's crest" })).toBeInTheDocument();
    rerender(<CrestAvatar seed={7} />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("§4.6 API client", () => {
  it("§4.6 parses the error envelope into ApiError with field errors", async () => {
    stubApi(null, () =>
      apiError(400, "VALIDATION_FAILED", "Check the highlighted fields.", [
        { path: "email", message: "Enter a valid email address." },
        { path: "email", message: "Second" },
        { bad: true },
      ]),
    );
    const error = await api("/anything").catch((caught: unknown) => caught);
    expect(isApiError(error, "VALIDATION_FAILED")).toBe(true);
    expect((error as ApiError).requestId).toBe("req_TEST");
    expect((error as ApiError).fieldErrors()).toEqual({ email: "Enter a valid email address." });
    expect(new ApiError("INTERNAL", "x", 500, "not-a-list").fieldErrors()).toEqual({});
  });

  it("§4.6 a non-envelope failure and a network failure map to safe errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("oops", { status: 502 }));
    expect(((await api("/x").catch((e: unknown) => e)) as ApiError).code).toBe("INTERNAL");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("offline"));
    expect(((await api("/x").catch((e: unknown) => e)) as ApiError).code).toBe("NETWORK");
  });

  it("§6.5 safeNext accepts only same-origin paths", () => {
    expect(safeNext("/wanted?x=1")).toBe("/wanted?x=1");
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil", "", null])
      expect(safeNext(bad)).toBeNull();
  });
});
