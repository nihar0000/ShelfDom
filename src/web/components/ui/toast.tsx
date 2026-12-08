import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { Toast as RadixToast } from "radix-ui";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { t } from "../../i18n/t.ts";
import { cn } from "../../lib/cn.ts";

export type ToastTone = "success" | "error" | "info";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastItem extends ToastInput {
  id: number;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** Toasts last 5 s and pause on hover or focus (§5.5). */
export const TOAST_DURATION_MS = 5_000;

const TONES: Record<ToastTone, { icon: ReactNode; classes: string }> = {
  success: { icon: <CheckCircle2 className="size-5 text-success" />, classes: "border-success" },
  error: { icon: <XCircle className="size-5 text-danger" />, classes: "border-danger" },
  info: { icon: <Info className="size-5 text-info" />, classes: "border-info" },
};

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((input: ToastInput) => {
    setItems((current) => [...current, { ...input, tone: input.tone ?? "info", id: nextId++ }]);
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      <RadixToast.Provider duration={TOAST_DURATION_MS} label={t("a11y.notifications")}>
        {children}
        {items.map((item) => (
          <RadixToast.Root
            key={item.id}
            type="foreground"
            onOpenChange={(open) => {
              if (!open) setItems((current) => current.filter((other) => other.id !== item.id));
            }}
            className={cn(
              "flex items-start gap-3 rounded-lg border-s-4 bg-surface p-4 text-ink shadow-3",
              TONES[item.tone].classes,
            )}
          >
            <span aria-hidden="true" className="mt-0.5">
              {TONES[item.tone].icon}
            </span>
            <div className="flex flex-1 flex-col gap-0.5">
              <RadixToast.Title className="font-semibold">{item.title}</RadixToast.Title>
              {item.description ? (
                <RadixToast.Description className="text-ink-muted text-sm">
                  {item.description}
                </RadixToast.Description>
              ) : null}
            </div>
            <RadixToast.Close
              aria-label={t("common.close")}
              className="-m-2 inline-flex size-11 items-center justify-center rounded-md hover:bg-surface-2"
            >
              <X className="size-4" aria-hidden="true" />
            </RadixToast.Close>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="fixed right-0 bottom-0 z-(--z-toast) m-0 flex w-full max-w-md list-none flex-col gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none md:right-4 md:bottom-4" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

/** Show a toast. Never the only place important information appears (§5.5). */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}
