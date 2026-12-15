/**
 * Same-origin JSON client for `/api/v1` (SPEC.md §4.6). Errors arrive as the
 * §4.6 envelope and are thrown as `ApiError`; successful bodies are parsed with
 * the shared Zod schema when one is given.
 */
import type { z } from "zod";
import type { ErrorCode } from "../../shared/errors.ts";
import { errorBodySchema } from "../../shared/schemas/common.ts";
import { t } from "../i18n/t.ts";

export class ApiError extends Error {
  readonly code: ErrorCode | "NETWORK";
  readonly status: number;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(
    code: ErrorCode | "NETWORK",
    message: string,
    status: number,
    details?: unknown,
    requestId?: string | null,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId ?? null;
  }

  /** Field errors from `details` (`[{ path, message }]`), keyed by path. */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const item of this.details as unknown[]) {
      if (item && typeof item === "object" && "path" in item && "message" in item) {
        const { path, message } = item as { path: unknown; message: unknown };
        if (typeof path === "string" && typeof message === "string" && !(path in out))
          out[path] = message;
      }
    }
    return out;
  }
}

export function isApiError(value: unknown, code?: ErrorCode): value is ApiError {
  return value instanceof ApiError && (code === undefined || value.code === code);
}

export interface RequestOptions<T> {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Sent as-is with its own type (the shelf photo upload, §4.7.8). */
  rawBody?: { data: Blob; contentType: string };
  headers?: Record<string, string>;
  schema?: z.ZodType<T>;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const method = options.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.rawBody ? { "Content-Type": options.rawBody.contentType } : {}),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.rawBody ? { body: options.rawBody.data } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("NETWORK", t("errors.SERVICE_UNAVAILABLE"), 0);
  }
  if (res.status === 204) return undefined as T;
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorBodySchema.safeParse(json);
    if (parsed.success) {
      const { code, message, details, requestId } = parsed.data.error;
      throw new ApiError(code, message, res.status, details, requestId);
    }
    throw new ApiError(
      "INTERNAL",
      t("errors.INTERNAL"),
      res.status,
      undefined,
      res.headers.get("X-Request-Id"),
    );
  }
  return options.schema ? options.schema.parse(json) : (json as T);
}
