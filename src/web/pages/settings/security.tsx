/** `/settings/security` (SPEC.md §2.1, FR-AUTH-07): sign out here or everywhere. */
import { PageHeader } from "../../components/layout/page-header.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useSignOut } from "../../hooks/use-session.ts";
import { t } from "../../i18n/t.ts";
import { SettingsBackLink } from "./back-link.tsx";

export function SecuritySettingsPage() {
  usePageTitle(t("securitySettings.title"));
  const device = useSignOut("device");
  const everywhere = useSignOut("everywhere");
  const failed = device.error ?? everywhere.error;
  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("settings.security")} />
      <div className="flex max-w-xl flex-col gap-4">
        <Card as="section" aria-labelledby="sign-out-heading" className="flex flex-col gap-3 p-5">
          <h2 id="sign-out-heading" className="text-xl">
            {t("securitySettings.signOutHeading")}
          </h2>
          <p className="text-ink-muted">{t("securitySettings.signOutBody")}</p>
          <Button
            variant="secondary"
            className="self-start"
            loading={device.isPending}
            onClick={() => device.mutate()}
          >
            {t("securitySettings.signOut")}
          </Button>
        </Card>
        <Card as="section" aria-labelledby="everywhere-heading" className="flex flex-col gap-3 p-5">
          <h2 id="everywhere-heading" className="text-xl">
            {t("securitySettings.everywhereHeading")}
          </h2>
          <p className="text-ink-muted">{t("securitySettings.everywhereBody")}</p>
          <Button
            variant="danger"
            className="self-start"
            loading={everywhere.isPending}
            onClick={() => everywhere.mutate()}
          >
            {t("securitySettings.everywhere")}
          </Button>
        </Card>
        {failed ? (
          <p role="alert" className="font-medium text-danger">
            {t("errors.INTERNAL")}
          </p>
        ) : null}
      </div>
    </>
  );
}
