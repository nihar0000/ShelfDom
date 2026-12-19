/** Report a user, listing, message or review (SPEC.md §5.5, FR-SAFE-01, FR-SAFE-02). */
import { useState } from "react";
import { REPORT_REASON, type ReportReason, type ReportTargetType } from "../../../shared/enums.ts";
import { VALIDATION_MESSAGES } from "../../../shared/schemas/common.ts";
import { useReport } from "../../hooks/use-safety.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";

export function ReportDialog({
  targetType,
  targetId,
  onClose,
}: {
  targetType: ReportTargetType;
  targetId: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const report = useReport();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (!reason) {
      setError(VALIDATION_MESSAGES.reportReason);
      return;
    }
    report.mutate(
      { targetType, targetId, reason, ...(details.trim() ? { details: details.trim() } : {}) },
      {
        onSuccess: () => {
          toast({ title: t("report.sent"), tone: "success" });
          onClose();
        },
        onError: (err) => {
          if (isApiError(err, "REPORT_DUPLICATE")) {
            toast({ title: t("report.duplicate"), tone: "info" });
            onClose();
          } else setError(isApiError(err) ? err.message : t("errorBoundary.body"));
        },
      },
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
              setReason(value as ReportReason);
              setError(null);
            }}
            options={REPORT_REASON.map((value) => ({ value, label: t(`report.reason_${value}`) }))}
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
