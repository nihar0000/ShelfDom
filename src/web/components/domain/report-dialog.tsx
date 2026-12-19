/** Report a user, listing, message, review or Tale (SPEC.md §5.5, FR-SAFE-01, FR-SAFE-02, 1.0.8). */
import { useState } from "react";
import { REPORT_REASON, type ReportTargetType, TALE_REPORT_REASON } from "../../../shared/enums.ts";
import { VALIDATION_MESSAGES } from "../../../shared/schemas/common.ts";
import { useReport } from "../../hooks/use-safety.ts";
import { useReportTale } from "../../hooks/use-tale.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";

type ReportDialogProps = { onClose: () => void } & (
  | { targetType: ReportTargetType; targetId: string; taleWorkId?: never }
  | { taleWorkId: string; targetType?: never; targetId?: never }
);

export function ReportDialog({ targetType, targetId, taleWorkId, onClose }: ReportDialogProps) {
  const { toast } = useToast();
  const memberReport = useReport();
  const taleReport = useReportTale(taleWorkId ?? "");
  const report = taleWorkId ? taleReport : memberReport;
  const reasons: readonly string[] = taleWorkId ? TALE_REPORT_REASON : REPORT_REASON;
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (!reason) {
      setError(VALIDATION_MESSAGES.reportReason);
      return;
    }
    const extra = details.trim() ? { details: details.trim() } : {};
    const callbacks = {
      onSuccess: () => {
        toast({ title: t("report.sent"), tone: "success" });
        onClose();
      },
      onError: (err: Error) => {
        if (isApiError(err, "REPORT_DUPLICATE")) {
          toast({ title: t("report.duplicate"), tone: "info" });
          onClose();
        } else setError(isApiError(err) ? err.message : t("errorBoundary.body"));
      },
    };
    if (taleWorkId)
      taleReport.mutate(
        { reason: reason as (typeof TALE_REPORT_REASON)[number], ...extra },
        callbacks,
      );
    else if (targetType && targetId)
      memberReport.mutate(
        { targetType, targetId, reason: reason as (typeof REPORT_REASON)[number], ...extra },
        callbacks,
      );
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={t("report.title")} description={t("report.description")}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <RadioGroup
            legend={t("report.reason")}
            value={reason ?? ""}
            onValueChange={(value) => {
              setReason(value);
              setError(null);
            }}
            options={reasons.map((value) => ({
              value,
              label: t(
                `report.reason_${value as (typeof REPORT_REASON)[number] | (typeof TALE_REPORT_REASON)[number]}`,
              ),
            }))}
          />
          <Field label={t("report.details")}>
            {(control) => (
              <Textarea
                {...control}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button type="submit" loading={report.isPending} loadingText={t("common.saving")}>
              {t("report.submit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
