/** `/settings/privacy` (SPEC.md §2.1, FR-SAFE-03): blocked members and marketing email. */
import { useOutletContext } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../../components/layout/page-states.tsx";
import { Avatar } from "../../components/ui/avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { useToast } from "../../components/ui/toast.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useBlocks, useSetBlocked } from "../../hooks/use-safety.ts";
import { useUpdateMe } from "../../hooks/use-update-me.ts";
import { t } from "../../i18n/t.ts";
import { SettingsBackLink } from "./back-link.tsx";

export function PrivacySettingsPage() {
  usePageTitle(t("privacySettings.title"));
  const user = useOutletContext<Me>();
  const update = useUpdateMe();
  const blocks = useBlocks();
  const unblock = useSetBlocked();
  const { toast } = useToast();
  const blocked = blocks.data?.items ?? [];

  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("privacySettings.title")} />
      <div className="flex max-w-xl flex-col gap-6">
        <Card as="section" aria-labelledby="blocked-heading" className="flex flex-col gap-3 p-4">
          <h2 id="blocked-heading" className="font-display text-lg">
            {t("privacySettings.blockedHeading")}
          </h2>
          {blocks.isPending ? (
            <ListSkeleton rows={2} />
          ) : blocks.isError ? (
            <QueryError error={blocks.error} onRetry={() => void blocks.refetch()} />
          ) : blocked.length === 0 ? (
            <p>{t("privacySettings.blockedEmpty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {blocked.map((member) => (
                <li key={member.id} className="flex items-center gap-3 py-2">
                  <Avatar avatar={member.avatar} displayName={member.displayName} size="sm" />
                  <span className="flex-1">
                    {member.displayName} (@{member.handle})
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`${t("privacySettings.unblock")} @${member.handle}`}
                    onClick={() =>
                      unblock.mutate(
                        { handle: member.handle, blocked: false },
                        {
                          onSuccess: () =>
                            toast({
                              title: t("privacySettings.unblocked", {
                                handle: `@${member.handle}`,
                              }),
                              tone: "success",
                            }),
                        },
                      )
                    }
                  >
                    {t("privacySettings.unblock")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4">
          <Switch
            label={t("privacySettings.marketing")}
            checked={user.marketingOptIn}
            disabled={update.isPending}
            onCheckedChange={(checked) => update.mutate({ marketingOptIn: checked })}
          />
        </Card>
      </div>
    </>
  );
}
