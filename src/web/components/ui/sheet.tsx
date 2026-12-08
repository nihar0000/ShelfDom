import { X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";
import { OVERLAY_CLASSES } from "./dialog.tsx";
import { IconButton } from "./icon-button.tsx";

export const Sheet = RadixDialog.Root;
export const SheetTrigger = RadixDialog.Trigger;
export const SheetClose = RadixDialog.Close;

export interface SheetContentProps {
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/**
 * Bottom sheet on phones, centred dialog from `md` up (§5.5). Same focus
 * behaviour as `Dialog`: trapped, Esc closes, focus returns to the trigger.
 */
export function SheetContent({
  title,
  description,
  children,
  footer,
  className,
}: SheetContentProps) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className={OVERLAY_CLASSES} />
      <RadixDialog.Content
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed inset-x-0 bottom-0 z-(--z-modal) flex max-h-[90dvh] flex-col gap-4 overflow-y-auto rounded-t-xl border border-border bg-surface px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-3",
          "md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[32rem] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-lg md:p-6",
          className,
        )}
      >
        <div aria-hidden="true" className="mx-auto h-1.5 w-12 rounded-full bg-border md:hidden" />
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
          <RadixDialog.Close asChild>
            <IconButton
              label={t("common.close")}
              icon={<X className="size-5" />}
              className="-me-2"
            />
          </RadixDialog.Close>
        </div>
        {children}
        {footer ? (
          <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}
