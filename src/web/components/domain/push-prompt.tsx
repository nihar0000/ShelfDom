/**
 * Contextual push opt-in (SPEC.md FR-NOTIF-02): offered once, after the
 * member's first listing or wanted entry, never on first visit. Pages call
 * `requestPushPrompt()`; the prompt mounted in the member shell decides.
 */
import { useEffect, useState } from "react";
import { useConfig } from "../../hooks/use-session.ts";
import { t } from "../../i18n/t.ts";
import { enablePush, pushSupport } from "../../lib/push.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { useToast } from "../ui/toast.tsx";

const EVENT = "shelfdom:push-prompt";
const SEEN_KEY = "shelfdom.pushPrompted";

export function requestPushPrompt(): void {
  window.dispatchEvent(new Event(EVENT));
}

function eligible(vapidKey: string | null | undefined): vapidKey is string {
  try {
    return (
      Boolean(vapidKey) &&
      pushSupport() === "supported" &&
      Notification.permission === "default" &&
      localStorage.getItem(SEEN_KEY) === null
    );
  } catch {
    // Storage can be blocked (private mode); then never prompt.
    return false;
  }
}

export function PushPrompt() {
  const config = useConfig();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = config.data?.vapidPublicKey;

  useEffect(() => {
    const show = () => {
      if (!eligible(key)) return;
      localStorage.setItem(SEEN_KEY, "1");
      setOpen(true);
    };
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, [key]);

  if (!open || !key) return null;
  return (
    <Dialog open onOpenChange={setOpen}>
      <DialogContent title={t("pushPrompt.heading")} description={t("pushPrompt.body")}>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t("pushPrompt.later")}
          </Button>
          <Button
            loading={busy}
            onClick={() => {
              setBusy(true);
              enablePush(key)
                .then((result) => {
                  if (result === "enabled")
                    toast({ title: t("notificationSettings.enabled"), tone: "success" });
                })
                .catch(() => toast({ title: t("notificationSettings.unsupported"), tone: "error" }))
                .finally(() => {
                  setBusy(false);
                  setOpen(false);
                });
            }}
          >
            {t("pushPrompt.enable")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
