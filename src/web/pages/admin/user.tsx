/** `/admin/users/:userId` (SPEC.md §2.1, §4.7.16, FR-ADMIN-02): suspend and unsuspend. */
import { useState } from "react";
import { Link, useParams } from "react-router";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../../components/layout/page-states.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { useToast } from "../../components/ui/toast.tsx";
import { useAdminUser, useSetSuspended } from "../../hooks/use-admin.ts";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { ReportRow } from "./report-row.tsx";

export function AdminUserPage() {
  usePageTitle(t("admin.memberTitle"));
  const { userId = "" } = useParams();
  const member = useAdminUser(userId);
  const suspend = useSetSuspended(userId);
  const { toast } = useToast();
  const [reason, setReason] = useState("");
  const error = suspend.error
    ? isApiError(suspend.error)
      ? suspend.error.message
      : t("errors.INTERNAL")
    : null;

  return (
    <>
      <meta name="robots" content="noindex" />
      <Link to="/admin/reports">{t("admin.backToQueue")}</Link>
      <PageHeader title={t("admin.memberTitle")} />
      {member.isPending ? (
        <ListSkeleton rows={3} />
      ) : member.isError ? (
        <QueryError error={member.error} onRetry={() => void member.refetch()} />
      ) : (
        <div className="flex max-w-2xl flex-col gap-4">
          <Card as="section" aria-labelledby="member-heading" className="flex flex-col gap-2 p-5">
            <h2 id="member-heading" className="flex flex-wrap items-center gap-2 text-xl">
              {member.data.user.displayName} (@{member.data.user.handle})
              {member.data.user.status === "suspended" ? (
                <Badge tone="danger">{t("admin.suspended")}</Badge>
              ) : null}
            </h2>
            <p>
              <Link to={`/u/${member.data.user.handle}`}>{t("admin.publicProfile")}</Link>
            </p>
            <p className="text-ink-muted text-sm">
              {t("admin.counts", {
                copies: member.data.counts.copies,
                listings: member.data.counts.listings,
                trades: member.data.counts.trades,
                reports: member.data.counts.reportsAgainst,
              })}
            </p>
            {member.data.user.suspendedReason ? (
              <p>{t("admin.suspendedFor", { reason: member.data.user.suspendedReason })}</p>
            ) : null}
          </Card>
          {member.data.user.role === "admin" ? null : (
            <Card
              as="section"
              aria-labelledby="moderate-heading"
              className="flex flex-col gap-3 p-5"
            >
              <h2 id="moderate-heading" className="text-xl">
                {t("admin.moderate")}
              </h2>
              {member.data.user.status === "suspended" ? (
                <Button
                  className="self-start"
                  loading={suspend.isPending}
                  onClick={() =>
                    suspend.mutate(null, {
                      onSuccess: () => toast({ title: t("admin.unsuspended"), tone: "success" }),
                    })
                  }
                >
                  {t("admin.unsuspend")}
                </Button>
              ) : (
                <form
                  noValidate
                  className="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    suspend.mutate(reason.trim(), {
                      onSuccess: () => {
                        setReason("");
                        toast({ title: t("admin.suspendedToast"), tone: "success" });
                      },
                    });
                  }}
                >
                  <Field label={t("admin.suspendReason")} required>
                    {(control) => (
                      <Textarea
                        {...control}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    )}
                  </Field>
                  <Button
                    type="submit"
                    variant="danger"
                    className="self-start"
                    loading={suspend.isPending}
                    disabled={reason.trim() === ""}
                  >
                    {t("admin.suspend")}
                  </Button>
                </form>
              )}
              {error ? (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              ) : null}
            </Card>
          )}
          <Card as="section" aria-labelledby="history-heading" className="flex flex-col gap-2 p-5">
            <h2 id="history-heading" className="text-xl">
              {t("admin.recentReports")}
            </h2>
            {member.data.recentReports.length === 0 ? (
              <p>{t("admin.noReports")}</p>
            ) : (
              <ul>
                {member.data.recentReports.map((report) => (
                  <ReportRow key={report.id} report={report} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
