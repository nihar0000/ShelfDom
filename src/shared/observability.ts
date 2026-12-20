/**
 * Error-report scrubbing shared by the Worker and browser Sentry SDKs
 * (SPEC.md §7.5, §6.11.3): no request bodies, cookies, auth headers, query
 * strings or user identity ever leave in an error report.
 */

interface ScrubbableRequest {
  url?: string;
  data?: unknown;
  cookies?: unknown;
  query_string?: unknown;
  headers?: Record<string, string>;
}

interface ScrubbableBreadcrumb {
  data?: Record<string, unknown> | undefined;
}

export interface ScrubbableEvent {
  request?: ScrubbableRequest;
  user?: unknown;
  breadcrumbs?: ScrubbableBreadcrumb[];
}

const SENSITIVE_HEADERS = new Set([
  "cookie",
  "authorization",
  "set-cookie",
  "x-forwarded-for",
  "cf-connecting-ip",
]);

/** A URL without its query string or fragment (tokens and postal codes can live there). */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.request) {
    const { url, headers } = event.request;
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;
    if (url) event.request.url = stripQuery(url);
    if (headers) {
      event.request.headers = Object.fromEntries(
        Object.entries(headers).filter(([name]) => !SENSITIVE_HEADERS.has(name.toLowerCase())),
      );
    }
  }
  delete event.user;
  for (const crumb of event.breadcrumbs ?? []) {
    for (const key of ["url", "from", "to"]) {
      const value = crumb.data?.[key];
      if (crumb.data && typeof value === "string") crumb.data[key] = stripQuery(value);
    }
  }
  return event;
}

/**
 * §7.5 SDK options shared by Worker and browser: every error, 5% of traces, and
 * no personal data collected. The spec's `sendDefaultPii: false` is spelled
 * `dataCollection` since SDK v11, whose defaults collect all of these.
 */
export const SENTRY_BASE_OPTIONS = {
  sampleRate: 1,
  tracesSampleRate: 0.05,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
  },
};
