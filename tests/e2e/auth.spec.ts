/**
 * E2E-01 (SPEC.md §8.1, §9 M2 acceptance criterion 2): join by email link →
 * onboarding → empty Home, through the fake Resend server. @auth
 */
import AxeBuilder from "@axe-core/playwright";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

const FAKE_UPSTREAM = "http://localhost:9100";
const ORIGIN = "http://localhost:4173";

/** A random private IP, so tests (and quick reruns) never share a rate-limit key. */
function randomIp(): string {
  const [a = 0, b = 0, c = 0] = crypto.getRandomValues(new Uint8Array(3));
  return `10.${a}.${b}.${c}`;
}
/**
 * Each test gets its own client IP for the API (the local runtime trusts the
 * header; Cloudflare overwrites it in production), so the per-IP sign-in limit
 * isn't shared by the parallel browser projects.
 */
async function useOwnIp(page: Page): Promise<string> {
  const ip = randomIp();
  await page.route("**/api/v1/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "cf-connecting-ip": ip } }),
  );
  return ip;
}

function uniqueEmail(browserName: string): string {
  return `e2e-${browserName}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

async function latestLink(request: APIRequestContext, email: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const res = await request.get(`${FAKE_UPSTREAM}/__emails?to=${encodeURIComponent(email)}`);
      const emails = (await res.json()) as { text: string }[];
      link = emails.at(-1)?.text.match(/https?:\/\/\S+\/auth\/verify#\S+/)?.[0];
      return link;
    })
    .toBeTruthy();
  return link as string;
}

test.describe("E2E-01 email-link sign-in @auth", () => {
  test("§4.7.3 FR-AUTH-04 link requests give the same response for unknown and known emails", async ({
    request,
  }) => {
    const ip = randomIp();
    const send = (email: string) =>
      request.post("/api/v1/auth/magic-link", {
        headers: { Origin: ORIGIN, "CF-Connecting-IP": ip },
        data: { email, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
      });
    const unknown = await send(uniqueEmail("unknown"));
    const known = await send(uniqueEmail("known"));
    expect(unknown.status()).toBe(202);
    expect(known.status()).toBe(202);
    expect(await unknown.json()).toEqual(await known.json());
  });

  test("E2E-01 join by email link → onboarding → empty Home; the link works once", async ({
    page,
    request,
    browserName,
  }) => {
    // A full journey: the real Turnstile widget, five screens and two axe scans.
    test.setTimeout(90_000);
    await useOwnIp(page);
    const email = uniqueEmail(browserName);

    await page.goto("/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Welcome to Shelfdom" }),
    ).toBeVisible();
    await page.getByLabel(/Email address/).fill(email);
    const submit = page.getByRole("button", { name: "Email me a sign-in link" });
    // Cloudflare's always-pass test site key issues a token after a moment.
    await expect(submit).toBeEnabled({ timeout: 20_000 });
    await submit.click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

    const link = await latestLink(request, email);
    // FR-AUTH-03: the token travels in the URL fragment, never the path or query.
    const url = new URL(link);
    expect(url.pathname).toBe("/auth/verify");
    expect(url.search).toBe("");
    expect(url.hash).toMatch(/^#token=[A-Za-z0-9_-]{43}$/);

    await page.goto(`${ORIGIN}${url.pathname}${url.hash}`);
    const signIn = page.getByRole("button", { name: "Sign in" });
    await expect(signIn).toBeVisible();
    // The fragment is removed from the address bar before anything else happens.
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    const verifyAxe = await new AxeBuilder({ page }).analyze();
    expect(verifyAxe.violations).toEqual([]);
    await signIn.click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Set up your profile" }),
    ).toBeVisible();
    await page.getByLabel(/Display name/).fill("Ada Lovelace");
    await page.getByLabel(/Display name/).blur();
    const handle = `ada_${Date.now().toString(36).slice(-6)}${Math.floor(Math.random() * 100)}`;
    await page.getByLabel(/^Handle/).fill(handle);
    await page.getByLabel(/Postal code/).fill("M5V 2T6");
    await page.getByLabel(/Postal code/).blur();
    await expect(
      page.getByText("You'll appear as being in the Downtown Toronto (CN Tower) area."),
    ).toBeVisible();
    await page.getByRole("checkbox", { name: "I'm 18 or older" }).click();
    await page.getByRole("checkbox", { name: /I accept the Terms/ }).click();
    const onboardingAxe = await new AxeBuilder({ page }).analyze();
    expect(onboardingAxe.violations).toEqual([]);
    await page.getByRole("button", { name: "Finish setup" }).click();

    await expect(page).toHaveURL(/\/home$/);
    await expect(
      page.getByRole("heading", { name: "Welcome to Shelfdom. Let's fill your shelves." }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Scan your first shelf" })).toBeVisible();

    // §6.2: the session cookie has the local attributes.
    const cookie = (await page.context().cookies()).find((c) => c.name === "sd_session");
    expect(cookie).toMatchObject({ httpOnly: true, path: "/" });
    // Playwright's WebKit build on Windows reports every cookie as SameSite=None;
    // the exact Set-Cookie header is asserted in tests/integration/auth.test.ts.
    if (browserName !== "webkit") expect(cookie?.sameSite).toBe("Lax");

    // FR-AUTH-03: the same link can't be used twice.
    await page.goto(`${ORIGIN}${url.pathname}${url.hash}`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  });

  test("§6.6 the 6th sign-in-link request within a minute from one IP returns 429 with Retry-After", async ({
    request,
  }) => {
    const ip = randomIp();
    const statuses: number[] = [];
    let retryAfter: string | undefined;
    for (let i = 0; i < 6; i += 1) {
      const res = await request.post("/api/v1/auth/magic-link", {
        headers: { Origin: ORIGIN, "CF-Connecting-IP": ip },
        data: { email: uniqueEmail(`limit${i}`), turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
      });
      statuses.push(res.status());
      retryAfter = res.headers()["retry-after"];
    }
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
    expect(retryAfter).toBe("60");
  });

  test("§6.5 a state-changing request without a matching Origin returns 403 CSRF_REJECTED", async ({
    request,
  }) => {
    const res = await request.post("/api/v1/auth/logout", {
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status()).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("CSRF_REJECTED");
  });

  test("§2.1 a visitor opening a member page is sent to sign in with next", async ({ page }) => {
    await page.goto("/settings/profile");
    await expect(page).toHaveURL(/\/login\?next=%2Fsettings%2Fprofile$/);
  });
});
