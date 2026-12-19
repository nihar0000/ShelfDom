/**
 * `/admin/reports/:reportId` (SPEC.md §2.1, FR-ADMIN-02, FR-TALE-03): the
 * reported content, message context, and the moderation actions.
 */
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { formatDisplayDate } from "../../../shared/dates.ts";
import type { ReportResolution } from "../../../shared/enums.ts";
import type { ReportDetail, ReportTarget } from "../../../shared/schemas/admin.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { ListSkeleton, QueryError } from "../../components/layout/page-states.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Field } from "../../components/ui/field.tsx";
import { RadioGroup } from "../../components/ui/radio-group.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { useToast } from "../../components/ui/toast.tsx";
import { useAdminReport, useResolveReport } from "../../hooks/use-admin.ts";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { personLabel } from "./report-row.tsx";

function TargetView({ target }: { target: ReportTarget }) {
  switch (target.kind) {
    case "user":
      return (
        <dl className="flex flex-col gap-1">
          <dt className="font-medium">{t("admin.displayName")}</dt>
          <dd>{target.displayName ?? "–"}</dd>
          <dt className="font-medium">{t("admin.bio")}</dt>
          <dd className="whitespace-pre-wrap">{target.bio ?? "–"}</dd>
        </dl>
      );
    case "copy":
      return (
        <dl className="flex flex-col gap-1">
          <dt className="font-medium">{target.title}</dt>
          <dd>{target.listed ? t("admin.listed") : t("admin.notListed")}</dd>
          <dt className="font-medium">{t("admin.sellerNotes")}</dt>
          <dd className="whitespace-pre-wrap">{target.sellerNotes ?? "–"}</dd>
          <dt className="font-medium">{t("admin.locationHint")}</dt>
          <dd>{target.locationHint ?? "–"}</dd>
        </dl>
      );
    case "message":
      return <p className="whitespace-pre-wrap">{target.body}</p>;
    case "review":
      return (
        <p className="whitespace-pre-wrap">
          {t("admin.rating", { rating: target.rating })} {target.comment ?? ""}
          {target.removed ? ` (${t("admin.removed")})` : ""}
        </p>
      );
    case "tale":
      return (
        <div className="flex flex-col gap-2">
          <p className="font-medium">
            <Link to={`/b/${target.workId}`}>{target.title}</Link>
          </p>
          <p>{target.hook ?? t("admin.taleCleared")}</p>
          {target.backstory ? <p className="whitespace-pre-wrap">{target.backstory}</p> : null}
          <p className="text-ink-muted text-sm">
            {t("admin.taleReports", { count: target.reportCount })}
          </p>
        </div>
      );
    case "gone":
      return <p>{t("admin.targetGone")}</p>;
  }
}

function ResolveForm({ report }: { report: ReportDetail }) {
  const resolve = useResolveReport(report.id);
  const navigate = useNavigate();
  const { toast } = useToast();
  const hasMember = report.targetUser !== null && report.targetUser.id !== null;
  const options: ReportResolution[] = hasMember
    ? ["dismissed", "content_removed", "user_warned", "user_suspended"]
    : ["dismissed", "content_removed"];
  const [resolution, setResolution] = useState<ReportResolution | null>(null);
  const [note, setNote] = useState("");
  const [warningText, setWarningText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fieldErrors = isApiError(resolve.error) ? resolve.error.fieldErrors() : {};

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!resolution) {
          setError(t("admin.chooseAction"));
          return;
        }
        resolve.mutate(
          {
            resolution,
            note: note.trim(),
            ...(resolution === "user_warned" ? { warningText: warningText.trim() } : {}),
          },
          {
            onSuccess: () => {
              toast({ title: t("admin.resolved"), tone: "success" });
              navigate("/admin/reports");
            },
            onError: (err) => setError(isApiError(err) ? err.message : t("errors.INTERNAL")),
          },
        );
      }}
    >
      <RadioGroup
        legend={t("admin.action")}
        value={resolution ?? ""}
        onValueChange={(value) => {
          setResolution(value as ReportResolution);
          setError(null);
        }}
        options={options.map((value) => ({
          value,
          label:
            value === "content_removed" && report.targetType === "tale"
              ? t("admin.clearTale")
              : t(`admin.resolution_${value}`),
        }))}
      />
      <Field
        label={resolution === "user_suspended" ? t("admin.suspendReason") : t("admin.note")}
        required
        {...(fieldErrors.note?.[0] ? { error: fieldErrors.note[0] } : {})}
      >
        {(control) => (
          <Textarea
            {...control}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
      {resolution === "user_warned" ? (
        <Field
          label={t("admin.warningText")}
          required
          {...(fieldErrors.warningText?.[0] ? { error: fieldErrors.warningText[0] } : {})}
        >
          {(control) => (
            <Textarea
              {...control}
              maxLength={500}
              value={warningText}
              onChange={(e) => setWarningText(e.target.value)}
            />
          )}
        </Field>
      ) : null}
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="self-start" loading={resolve.isPending}>
        {t("admin.resolve")}
      </Button>
    </form>
  );
}

export function AdminReportDetailPage() {
  usePageTitle(t("admin.reportTitle"));
  const { reportId = "" } = useParams();
  const report = useAdminReport(reportId);
  return (
    <>
      <meta name="robots" content="noindex" />
      <Link to="/admin/reports">{t("admin.backToQueue")}</Link>
      <PageHeader title={t("admin.reportTitle")} />
      {report.isPending ? (
        <ListSkeleton rows={3} />
      ) : report.isError ? (
        <QueryError error={report.error} onRetry={() => void report.refetch()} />
      ) : (
        <div className="flex max-w-2xl flex-col gap-4">
          <Card as="section" aria-labelledby="report-heading" className="flex flex-col gap-2 p-5">
            <h2 id="report-heading" className="text-xl">
              {t(`report.reason_${report.data.reason}`)} ·{" "}
              {t(`admin.target_${report.data.targetType}`)}
            </h2>
            <p className="text-ink-muted text-sm">
              {t("admin.reportLine", {
                reporter: personLabel(report.data.reporter),
                target: personLabel(report.data.targetUser),
                date: formatDisplayDate(Date.parse(report.data.createdAt), Date.now()),
              })}
            </p>
            {report.data.details ? (
              <p className="whitespace-pre-wrap">{report.data.details}</p>
            ) : null}
            {report.data.targetUser?.id ? (
              <Link to={`/admin/users/${report.data.targetUser.id}`}>{t("admin.viewMember")}</Link>
            ) : null}
          </Card>
          <Card as="section" aria-labelledby="target-heading" className="flex flex-col gap-2 p-5">
            <h2 id="target-heading" className="text-xl">
              {t("admin.reported")}
            </h2>
            <TargetView target={report.data.target} />
          </Card>
          {report.data.context ? (
            <Card
              as="section"
              aria-labelledby="context-heading"
              className="flex flex-col gap-2 p-5"
            >
              <h2 id="context-heading" className="text-xl">
                {t("admin.context")}
              </h2>
              <ol className="flex flex-col gap-2">
                {report.data.context.map((message) => (
                  <li
                    key={message.id}
                    className={message.reported ? "border-danger border-l-4 pl-3" : "pl-4"}
                  >
                    <span className="text-ink-muted text-sm">
                      {message.senderHandle ? `@${message.senderHandle}` : t("admin.system")}
                      {message.reported ? ` · ${t("admin.reportedMessage")}` : ""}
                    </span>
                    <p className="whitespace-pre-wrap">{message.body}</p>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}
          {report.data.status === "open" ? (
            <Card
              as="section"
              aria-labelledby="resolve-heading"
              className="flex flex-col gap-3 p-5"
            >
              <h2 id="resolve-heading" className="text-xl">
                {t("admin.resolve")}
              </h2>
              <ResolveForm report={report.data} />
            </Card>
          ) : (
            <p>
              {t("admin.alreadyResolved", {
                resolution: report.data.resolution
                  ? t(`admin.resolution_${report.data.resolution}`)
                  : "",
              })}
            </p>
          )}
        </div>
      )}
    </>
  );
}
