/**
 * A conversation's messages (SPEC.md §5.5, FR-MSG-04, FR-MSG-06, FR-SAFE-06):
 * `role="log"` so new messages are announced politely; incoming messages with
 * a link and payment pressure carry a scam warning.
 */
import { AlertTriangle } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatDisplayDate } from "../../../shared/dates.ts";
import { hasScamPattern, type Message } from "../../../shared/schemas/messages.ts";
import type { OutgoingMessage } from "../../hooks/use-messages.ts";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { Button } from "../ui/button.tsx";

export function MessageThread({
  messages,
  outbox,
  counterpart,
  onRetry,
}: {
  messages: readonly Message[];
  outbox: readonly OutgoingMessage[];
  counterpart: string;
  onRetry: (clientId: string) => void;
}) {
  const end = useRef<HTMLLIElement>(null);
  const count = messages.length + outbox.length;
  // Keep the newest message in view as the thread grows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll only when the count changes
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [count]);

  return (
    <div role="log" aria-live="polite">
      <ol className="flex flex-col gap-3">
        {messages.map((message) =>
          message.kind === "system" ? (
            <li key={message.id} className="self-center text-center text-ink-muted text-sm">
              <span className="sr-only">{`${t("messages.system")}: `}</span>
              {message.body}
            </li>
          ) : (
            <li
              key={message.id}
              className={cn(
                "flex max-w-[80%] flex-col gap-1",
                message.mine ? "self-end items-end" : "self-start",
              )}
            >
              <span className="sr-only">{`${message.mine ? t("messages.you") : counterpart}: `}</span>
              <p
                className={cn(
                  "whitespace-pre-line px-3 py-2",
                  message.mine ? "bg-primary text-on-primary" : "border border-border bg-surface",
                )}
              >
                {message.body}
              </p>
              {!message.mine && hasScamPattern(message.body) ? (
                <p role="note" className="flex items-start gap-1 text-sm text-warning">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {t("messages.scamWarning")}
                </p>
              ) : null}
              <span className="text-ink-muted text-xs">
                {formatDisplayDate(Date.parse(message.createdAt), Date.now())}
              </span>
            </li>
          ),
        )}
        {outbox.map((item) => (
          <li key={item.clientId} className="flex max-w-[80%] flex-col items-end gap-1 self-end">
            <p className="whitespace-pre-line bg-primary/70 px-3 py-2 text-on-primary">
              {item.body}
            </p>
            {item.status === "sending" ? (
              <span className="text-ink-muted text-xs">{t("messages.sending")}</span>
            ) : (
              <span className="flex items-center gap-2 text-danger text-sm">
                {t("messages.failed")}
                <Button variant="link" size="sm" onClick={() => onRetry(item.clientId)}>
                  {t("messages.retry")}
                </Button>
              </span>
            )}
          </li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>
    </div>
  );
}
