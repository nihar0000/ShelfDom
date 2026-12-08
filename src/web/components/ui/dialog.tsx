import { X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { IconButton } from "./icon-button.tsx";

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;
export const DialogClose = RadixDialog.Close;

export const OVERLAY_CLASSES = "fixed inset-0 z-(--z-overlay) bg-ink/50";

export interface DialogContentProps {
  title: string;
  description?: string;
  children?: ReactNode;
  /** Buttons row; rendered at the bottom. */
  footer?: ReactNode;
  className?: string;
  hideCloseButton?: boolean;
}

/**
 * Centred dialog (§5.5). Radix traps focus, closes on Esc and returns focus to
 * the trigger. Every dialog has a title; the description is optional.
 */
export function DialogContent({
  title,
  description,
  children,
  footer,
  className,
  hideCloseButton = false,
}: DialogContentProps) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className={OVERLAY_CLASSES} />
      <RadixDialog.Content
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed top-1/2 left-1/2 z-(--z-modal) flex max-h-[min(90dvh,48rem)] w-[min(calc(100vw-2rem),32rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-surface p-6 text-ink shadow-3",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <RadixDialog.Title className="font-semibold text-ink text-xl">
              {title}
            </RadixDialog.Title>
            {description ? (
              <RadixDialog.Description className="text-ink-muted">
                {description}
              </RadixDialog.Description>
            ) : null}
          </div>
          {hideCloseButton ? null : (
            <RadixDialog.Close asChild>
              <IconButton
                label={t("common.close")}
                icon={<X className="size-5" />}
                className="-me-2 -mt-2"
              />
            </RadixDialog.Close>
          )}
        </div>
        {children}
        {footer ? <div className="mt-2 flex flex-wrap justify-end gap-3">{footer}</div> : null}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
