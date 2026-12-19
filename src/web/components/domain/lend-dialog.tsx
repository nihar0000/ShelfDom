/** The **Lend** dialog on a copy (SPEC.md §2.2 flow, FR-LOAN-01, E-7.3). */
import { useState } from "react";
import { DAY_MS } from "../../../shared/dates.ts";
import { VALIDATION_MESSAGES } from "../../../shared/schemas/common.ts";
import { LOAN_DUE_MAX_DAYS } from "../../../shared/schemas/loans.ts";
import { useLend } from "../../hooks/use-loans.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";

/** `YYYY-MM-DD` in the member's own time zone, for the date picker's bounds. */
function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Midday in Toronto on the chosen date, so the server sees the same calendar day. */
function dueIso(date: string): string {
  return `${date}T17:00:00.000Z`;
}

export function LendDialog({ copyId, onClose }: { copyId: string; onClose: () => void }) {
  const { toast } = useToast();
  const lend = useLend();
  const [kind, setKind] = useState<"name" | "member">("name");
  const [who, setWho] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const now = Date.now();

  const submit = () => {
    const value = who.trim().replace(/^@/, "");
    if (!value || value.length > 40) {
      setErrors({ who: VALIDATION_MESSAGES.loanBorrower });
      return;
    }
    setErrors({});
    lend.mutate(
      {
        copyId,
        ...(kind === "name" ? { borrowerName: value } : { borrowerHandle: value }),
        ...(due ? { dueAt: dueIso(due) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: () => {
          toast({ title: t("loans.lent"), tone: "success" });
          onClose();
        },
        onError: (error) => {
          if (isApiError(error, "BORROWER_NOT_FOUND") || isApiError(error, "BLOCKED"))
            setErrors({ who: error.message });
          else if (isApiError(error)) {
            const fields = error.fieldErrors();
            setErrors({
              ...(fields.borrowerName ? { who: fields.borrowerName } : {}),
              ...(fields.dueAt ? { due: fields.dueAt } : {}),
              ...(fields.note ? { note: fields.note } : {}),
              form: error.message,
            });
          }
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={t("loans.lendTitle")}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <RadioGroup
            legend={t("loans.borrowerKind")}
            value={kind}
            onValueChange={(value) => setKind(value === "member" ? "member" : "name")}
            options={[
              { value: "name", label: t("loans.borrowerKindName") },
              { value: "member", label: t("loans.borrowerKindMember") },
            ]}
          />
          <Field
            label={kind === "name" ? t("loans.borrowerName") : t("loans.borrowerHandle")}
            {...(kind === "name" ? { description: t("loans.borrowerNameHelp") } : {})}
            error={errors.who ?? null}
            required
          >
            {(control) => (
              <Input
                {...control}
                maxLength={41}
                autoComplete="off"
                value={who}
                onChange={(e) => setWho(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("loans.dueLabel")} error={errors.due ?? null}>
            {(control) => (
              <Input
                {...control}
                kind="date"
                min={localDate(now + DAY_MS)}
                max={localDate(now + LOAN_DUE_MAX_DAYS * DAY_MS)}
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("loans.noteLabel")} error={errors.note ?? null}>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                maxLength={280}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button type="submit" loading={lend.isPending} loadingText={t("common.saving")}>
              {t("loans.lend")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
