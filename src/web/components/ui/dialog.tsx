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
 * Bottom sheet on phones, centred dialog from `md` up (§5.5, E2E-12). Radix
 * traps focus, closes on Esc and returns focus to the trigger. Every dialog has
 * a title; the description is optional.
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
          "fixed inset-x-0 bottom-0 z-(--z-modal) flex max-h-[90dvh] flex-col gap-4 overflow-y-auto border border-border bg-surface px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-3",
          "md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[min(90dvh,48rem)] md:w-[32rem] md:-translate-x-1/2 md:-translate-y-1/2 md:p-6",
          className,
        )}
      >
        <div aria-hidden="true" className="mx-auto h-1.5 w-12 shrink-0 bg-border md:hidden" />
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
        {footer ? (
          <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
            {footer}
          </div>
        ) : null}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
