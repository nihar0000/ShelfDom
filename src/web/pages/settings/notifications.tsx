/**
 * `/settings/notifications` (SPEC.md §2.1, FR-NOTIF-02, FR-NOTIF-03,
 * FR-NOTIF-06): push on this device, per-type push toggles and the digest.
 */
import { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { useToast } from "../../components/ui/toast.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useConfig } from "../../hooks/use-session.ts";
import { useUpdateMe } from "../../hooks/use-update-me.ts";
import { type MessageKey, t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { currentSubscription, disablePush, enablePush, pushSupport } from "../../lib/push.ts";
import { SettingsBackLink } from "./back-link.tsx";

type PushCategory = keyof Me["notifyPrefs"]["push"];
const CATEGORIES: readonly { key: PushCategory; label: MessageKey }[] = [
  { key: "offers", label: "notificationSettings.offers" },
  { key: "messages", label: "notificationSettings.messages" },
  { key: "wanted", label: "notificationSettings.wanted" },
  { key: "loans", label: "notificationSettings.loans" },
  { key: "trades", label: "notificationSettings.trades" },
];

function PushDevice() {
  const { toast } = useToast();
  const config = useConfig();
  const support = pushSupport();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(
    support === "supported" &&
      typeof Notification !== "undefined" &&
      Notification.permission === "denied"
      ? t("notificationSettings.denied")
      : null,
  );

  useEffect(() => {
    let live = true;
    void currentSubscription()
      .then((subscription) => live && setOn(subscription !== null))
      .catch(() => live && setOn(false));
    return () => {
      live = false;
    };
  }, []);

  if (support === "unsupported") return <p>{t("notificationSettings.unsupported")}</p>;
  if (support === "ios-needs-install") return <p>{t("notificationSettings.ios")}</p>;
  const key = config.data?.vapidPublicKey;
  if (config.isSuccess && !key) return <p>{t("notificationSettings.unavailable")}</p>;

  const toggle = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (on) {
        await disablePush();
        setOn(false);
        toast({ title: t("notificationSettings.disabled"), tone: "success" });
      } else if (key) {
        const result = await enablePush(key);
        if (result === "denied") setProblem(t("notificationSettings.denied"));
        else {
          setOn(true);
          toast({ title: t("notificationSettings.enabled"), tone: "success" });
        }
      }
    } catch (error) {
      setProblem(isApiError(error) ? error.message : t("notificationSettings.unsupported"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p role="status">
        {on ? t("notificationSettings.pushOn") : t("notificationSettings.pushOff")}
      </p>
      {problem ? (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      ) : null}
      <div>
        <Button
          variant={on ? "secondary" : "primary"}
          loading={busy || on === null}
          disabled={!key}
          onClick={() => void toggle()}
        >
          {on ? t("notificationSettings.disable") : t("notificationSettings.enable")}
        </Button>
      </div>
    </div>
  );
}

export function NotificationSettingsPage() {
  usePageTitle(t("notificationSettings.title"));
  const user = useOutletContext<Me>();
  const update = useUpdateMe();
  const prefs = user.notifyPrefs;
  const save = (next: Me["notifyPrefs"]) => update.mutate({ notifyPrefs: next });
  // §4.7.17: the one-click unsubscribe link lands here.
  const [params] = useSearchParams();

  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("notificationSettings.title")} />
      <div className="flex max-w-xl flex-col gap-6">
        {params.get("unsubscribed") === "1" ? (
          <p role="status" className="border border-border bg-surface-2 p-3">
            {t("notificationSettings.unsubscribed")}
          </p>
        ) : null}
        <Card as="section" aria-labelledby="push-heading" className="flex flex-col gap-3 p-4">
          <h2 id="push-heading" className="font-display text-lg">
            {t("notificationSettings.pushHeading")}
          </h2>
          <PushDevice />
        </Card>
        <Card as="section" aria-labelledby="categories-heading" className="flex flex-col gap-3 p-4">
          <h2 id="categories-heading" className="font-display text-lg">
            {t("notificationSettings.categories")}
          </h2>
          {CATEGORIES.map(({ key, label }) => (
            <Switch
              key={key}
              label={t(label)}
              checked={prefs.push[key]}
              disabled={update.isPending}
              onCheckedChange={(checked) =>
                save({ ...prefs, push: { ...prefs.push, [key]: checked } })
              }
            />
          ))}
        </Card>
        <Card className="p-4">
          <Switch
            label={t("notificationSettings.digest")}
            checked={prefs.digest}
            disabled={update.isPending}
            onCheckedChange={(checked) => save({ ...prefs, digest: checked })}
          />
        </Card>
      </div>
    </>
  );
}
