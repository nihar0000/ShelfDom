/**
 * Outgoing email (SPEC.md §3.2, §4.9): an `EmailSender` interface with a Resend
 * implementation. The base URL comes from the environment so tests can point it
 * at a fake upstream (§8.1). Addresses and bodies are never logged.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface EmailSender {
  /** Resolves when the provider accepted the message; throws otherwise. */
  send(message: EmailMessage): Promise<void>;
}

export class EmailSendError extends Error {
  readonly status: number | null;
  constructor(status: number | null) {
    super(status === null ? "Email provider unreachable" : `Email provider returned ${status}`);
    this.name = "EmailSendError";
    this.status = status;
  }
}

const TIMEOUT_MS = 8_000;

export function createResendSender(options: {
  baseUrl: string;
  apiKey: string;
  from: string;
}): EmailSender {
  return {
    async send(message) {
      let res: Response;
      try {
        res = await fetch(`${options.baseUrl}/emails`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: options.from,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text,
            ...(message.headers ? { headers: message.headers } : {}),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new EmailSendError(null);
      }
      if (!res.ok) throw new EmailSendError(res.status);
    },
  };
}
