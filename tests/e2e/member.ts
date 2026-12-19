/**
 * End-to-end helper: a fresh, onboarded member signed in through the real
 * email-link API (fake Resend), so M3+ journeys start on `/home`.
 */
import { expect, type Page } from "@playwright/test";

const FAKE_UPSTREAM = "http://localhost:9100";
export const ORIGIN = "http://localhost:4173";

function randomIp(): string {
  const [a = 0, b = 0, c = 0] = crypto.getRandomValues(new Uint8Array(3));
  return `10.${a}.${b}.${c}`;
}

export interface SignedInMember {
  handle: string;
  /** Origin and client IP headers for direct `page.request` API calls. */
  headers: Record<string, string>;
}

export async function signInNewMember(
  page: Page,
  browserName: string,
  displayName = "Scan Tester",
): Promise<SignedInMember> {
  const ip = randomIp();
  // Own client IP per test, so per-IP limits aren't shared by parallel projects.
  await page.route("**/api/v1/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "cf-connecting-ip": ip } }),
  );
  const headers = { Origin: ORIGIN, "CF-Connecting-IP": ip };
  const email = `e2e-m3-${browserName}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const requested = await page.request.post("/api/v1/auth/magic-link", {
    headers,
    data: { email, turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
  });
  expect(requested.status()).toBe(202);

  let token: string | null = null;
  await expect
    .poll(async () => {
      const res = await page.request.get(
        `${FAKE_UPSTREAM}/__emails?to=${encodeURIComponent(email)}`,
      );
      const emails = (await res.json()) as { text: string }[];
      token = emails.at(-1)?.text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1] ?? null;
      return token;
    })
    .toBeTruthy();

  const verified = await page.request.post("/api/v1/auth/magic-link/verify", {
    headers,
    data: { token },
  });
  expect(verified.status()).toBe(200);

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
  return { handle, headers };
}
