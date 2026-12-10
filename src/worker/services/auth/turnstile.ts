/**
 * Cloudflare Turnstile verification (SPEC.md §4.9, FR-AUTH-05).
 * The token must verify with `success: true` and `action = "magic_link"`.
 * Cloudflare's documented test keys return no action; their results
 * (`metadata.result_with_testing_key`) are accepted outside production only.
 */
import { z } from "zod";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 8_000;

const siteverifySchema = z.object({
  success: z.boolean(),
  action: z.string().optional(),
  metadata: z.object({ result_with_testing_key: z.boolean().optional() }).optional(),
});

export interface TurnstileInput {
  secret: string;
  token: string;
  remoteIp: string | null;
  production: boolean;
}

/** True only for a valid, unexpired token issued for the sign-in form. */
export async function verifyTurnstile(input: TurnstileInput): Promise<boolean> {
  const form = new FormData();
  form.set("secret", input.secret);
  form.set("response", input.token);
  if (input.remoteIp) form.set("remoteip", input.remoteIp);
  let json: unknown;
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return false;
    json = await res.json();
  } catch {
    return false;
  }
  const parsed = siteverifySchema.safeParse(json);
  if (!parsed.success || !parsed.data.success) return false;
  if (parsed.data.action === "magic_link") return true;
  return !input.production && parsed.data.metadata?.result_with_testing_key === true;
}
