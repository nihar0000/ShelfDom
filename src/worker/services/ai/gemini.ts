/**
 * Gemini client (SPEC.md §4.9, FR-SCAN-05, E-2.8, E-2.10, §6.11.8).
 * `generateContent` with a JSON response schema, a 30 s timeout and one retry on
 * timeout, HTTP 5xx or invalid JSON. Each attempt takes one request from the
 * daily AI budget. No member identifier is ever sent.
 */
import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Db } from "../../db/client.ts";
import type { AppConfig } from "../../env.ts";
import { AppError } from "../../lib/app-error.ts";
import { type AiPurpose, reserveAiRequest } from "./budget.ts";

export const GEMINI_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 2;
const BLOCKING_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "IMAGE_SAFETY",
]);

const responseSchema = z.object({
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z
          .object({ parts: z.array(z.object({ text: z.string().optional() })).optional() })
          .optional(),
      }),
    )
    .optional(),
});

export type GeminiResult<T> =
  | { kind: "ok"; data: T; attempts: number }
  /** The safety filter blocked the input or the answer (E-2.10). */
  | { kind: "blocked"; attempts: number };

/** Thrown when both attempts fail (E-2.8); `attempts` tells how much budget was used. */
export class GeminiFailedError extends Error {
  constructor(readonly attempts: number) {
    super("Gemini request failed");
    this.name = "GeminiFailedError";
  }
}

export interface GenerateJsonInput<T extends z.ZodType> {
  db: Db;
  config: Pick<
    AppConfig,
    "GEMINI_BASE_URL" | "GEMINI_MODEL" | "GEMINI_API_KEY" | "GEMINI_DAILY_REQUEST_BUDGET"
  >;
  clock: () => number;
  purpose: AiPurpose;
  prompt: string;
  image?: { mimeType: "image/jpeg" | "image/webp"; bytes: Uint8Array };
  responseSchema: object;
  output: T;
  timeoutMs?: number;
  /** Appended to the prompt for the retry after an answer fails validation (§13.3 Tales). */
  retryHint?: string;
}

/**
 * Throws `AppError("AI_BUDGET_EXHAUSTED")` when no budget is left for an attempt,
 * `GeminiFailedError` after the retry fails, `AppError("SERVICE_UNAVAILABLE")`
 * when no API key is configured.
 */
export async function generateJson<T extends z.ZodType>(
  input: GenerateJsonInput<T>,
): Promise<GeminiResult<z.infer<T>>> {
  const apiKey = input.config.GEMINI_API_KEY;
  if (!apiKey) throw new AppError("SERVICE_UNAVAILABLE");
  const url = `${input.config.GEMINI_BASE_URL}/v1beta/models/${input.config.GEMINI_MODEL}:generateContent`;
  const requestBody = (hinted: boolean) => {
    const prompt =
      hinted && input.retryHint ? `${input.prompt}\n\n${input.retryHint}` : input.prompt;
    const parts: object[] = [{ text: prompt }];
    if (input.image) {
      parts.push({
        inline_data: {
          mime_type: input.image.mimeType,
          data: Buffer.from(input.image.bytes).toString("base64"),
        },
      });
    }
    return JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: input.responseSchema,
        maxOutputTokens: 4096,
      },
    });
  };
  let invalidAnswer = false;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (!(await reserveAiRequest(input.db, input.config, input.clock(), input.purpose))) {
      if (attempt === 1) throw new AppError("AI_BUDGET_EXHAUSTED");
      throw new GeminiFailedError(attempt - 1);
    }
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: requestBody(invalidAnswer),
        signal: AbortSignal.timeout(input.timeoutMs ?? GEMINI_TIMEOUT_MS),
      });
    } catch {
      continue; // timeout or network error: retry once
    }
    if (res.status >= 500) continue;
    if (!res.ok) throw new GeminiFailedError(attempt);

    const parsed = responseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) continue;
    const first = parsed.data.candidates?.[0];
    if (
      parsed.data.promptFeedback?.blockReason ||
      (first?.finishReason && BLOCKING_FINISH_REASONS.has(first.finishReason))
    ) {
      return { kind: "blocked", attempts: attempt };
    }
    const text = first?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      invalidAnswer = true;
      continue; // invalid JSON: retry once
    }
    const output = input.output.safeParse(json);
    if (output.success) return { kind: "ok", data: output.data, attempts: attempt };
    invalidAnswer = true;
  }
  throw new GeminiFailedError(MAX_ATTEMPTS);
}
