import { AlertTriangle, Copy } from "lucide-react";
import { useState } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { Button } from "./button.tsx";

export interface ErrorStateProps {
  title: string;
  description: string;
  /** Shown as "Reference: req_…" and copyable, for support (§5.6). */
  requestId?: string | null;
  onRetry?: () => void;
  headingLevel?: "h1" | "h2" | "h3";
  className?: string;
}

export function ErrorState({
  title,
  description,
  requestId,
  onRetry,
  headingLevel = "h2",
  className,
}: ErrorStateProps) {
  const Heading = headingLevel;
  const [copied, setCopied] = useState(false);

  const copyReference = async (): Promise<void> => {
    if (!requestId) return;
    try {
      await navigator.clipboard.writeText(requestId);
      setCopied(true);
    } catch {
      // Clipboard can be blocked; the reference stays visible for manual copying.
      setCopied(false);
    }
  };

  return (
    <div
      role="alert"
      className={cn(
        "mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center",
        className,
      )}
    >
      <AlertTriangle aria-hidden="true" className="size-10 text-danger" />
      <Heading
        tabIndex={headingLevel === "h1" ? -1 : undefined}
        className={cn(headingLevel === "h1" ? "" : "font-display text-2xl text-ink")}
      >
        {title}
      </Heading>
      <p className="text-ink-muted">{description}</p>
      {onRetry ? <Button onClick={onRetry}>{t("common.tryAgain")}</Button> : null}
      {requestId ? (
        <div className="flex flex-wrap items-center justify-center gap-2 text-ink-subtle text-sm">
          <span className="tabular select-all">{t("common.reference", { requestId })}</span>
          <Button
            variant="ghost"
            size="sm"
            icon={<Copy className="size-4" />}
            onClick={copyReference}
          >
            {copied ? t("common.referenceCopied") : t("common.copyReference")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
