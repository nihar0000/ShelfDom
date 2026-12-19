/**
 * End-to-end helper: a fresh, onboarded member signed in through the real
 * email-link API (fake Resend), so M3+ journeys start on `/home`.
 */
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page } from "@playwright/test";

const FAKE_UPSTREAM = "http://localhost:9100";
export const ORIGIN = "http://localhost:4173";

function randomIp(): string {
  const [a = 0, b = 0, c = 0] = crypto.getRandomValues(new Uint8Array(3));
  return `10.${a}.${b}.${c}`;
}

export interface SignedInMember {
  handle: string;
  email: string;
  /** Origin and client IP headers for direct `page.request` API calls. */
  headers: Record<string, string>;
}

/** Signs `page` in as `email` through the email link (fake Resend); returns the API headers. */
export async function signInByEmail(page: Page, email: string): Promise<Record<string, string>> {
  const ip = randomIp();
  // Own client IP per test, so per-IP limits aren't shared by parallel projects.
  await page.unroute("**/api/v1/**");
  await page.route("**/api/v1/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "cf-connecting-ip": ip } }),
  );
  const headers = { Origin: ORIGIN, "CF-Connecting-IP": ip };
  const before = await sentEmails(page, email);
  const requested = await page.request.post("/api/v1/auth/magic-link", {
    headers,
    data: { email, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  expect(requested.status()).toBe(202);

  let token: string | null = null;
  await expect
    .poll(async () => {
      const emails = await sentEmails(page, email);
      if (emails.length === before.length) return null;
      token = emails.at(-1)?.text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1] ?? null;
      return token;
    })
    .toBeTruthy();

  const verified = await page.request.post("/api/v1/auth/magic-link/verify", {
    headers,
    data: { token },
  });
  expect(verified.status()).toBe(200);
  return headers;
}

async function sentEmails(page: Page, email: string): Promise<{ text: string }[]> {
  const res = await page.request.get(`${FAKE_UPSTREAM}/__emails?to=${encodeURIComponent(email)}`);
  return (await res.json()) as { text: string }[];
}

/**
 * A signed-in, onboarded member. `email` defaults to a fresh address; a fixed
 * one (an admin in `ADMIN_EMAILS`) may already be onboarded from an earlier run.
 */
export async function signInNewMember(
  page: Page,
  browserName: string,
  displayName = "Scan Tester",
  email = `e2e-m3-${browserName}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`,
): Promise<SignedInMember> {
  const headers = await signInByEmail(page, email);
  const me = (await (await page.request.get("/api/v1/me", { headers })).json()) as {
    status: string;
    handle: string;
  };
  if (me.status !== "pending_onboarding") return { handle: me.handle, email, headers };

  const config = (await (await page.request.get("/api/v1/config")).json()) as {
    legal: { termsVersion: string; privacyVersion: string };
  };
  const handle = `m3_${Date.now().toString(36).slice(-6)}${Math.floor(Math.random() * 1000)}`;
  const onboarded = await page.request.post("/api/v1/me/onboarding", {
    headers,
    data: {
      displayName,
      handle,
      postalCode: "M5V 2T6",
      ageAttested: true,
      acceptTerms: true,
      termsVersion: config.legal.termsVersion,
      privacyVersion: config.legal.privacyVersion,
    },
  });
  expect(onboarded.status()).toBe(200);
  return { handle, email, headers };
}

export interface Actor extends SignedInMember {
  page: Page;
}

/** A member in their own browser context. */
export async function newMember(
  browser: Browser,
  browserName: string,
  name: string,
  email?: string,
): Promise<Actor> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const member = await signInNewMember(page, browserName, name, email);
  return { ...member, page };
}

/** The work for `isbn`, through the catalogue lookup (fake Open Library). */
export async function workIdFor(actor: Actor, isbn: string): Promise<string> {
  const res = await actor.page.request.get(`/api/v1/books/isbn/${isbn}`, {
    headers: actor.headers,
  });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { work: { id: string } }).work.id;
}

/** Adds a copy of `work` to the actor's library; `for_sale` lists it at $12.50. Returns the copy ID. */
export async function addCopy(
  actor: Actor,
  work: string,
  visibility: "private" | "for_sale" = "private",
): Promise<string> {
  const res = await actor.page.request.post("/api/v1/library", {
    headers: actor.headers,
    data: {
      workId: work,
      addedVia: "barcode",
      visibility,
      ...(visibility === "for_sale" ? { condition: "very_good", askingPriceCents: 1250 } : {}),
    },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { copy: { id: string } }).copy.id;
}

export async function expectNoAxeViolations(page: Page, browserName: string) {
  // shortcut: axe crashes Playwright's Firefox page process (see library.spec.ts);
  // scanned on Chromium and WebKit only. Retry on the next Playwright upgrade.
  if (browserName === "firefox") return;
  const result = await new AxeBuilder({ page }).analyze();
  expect(result.violations).toEqual([]);
}
