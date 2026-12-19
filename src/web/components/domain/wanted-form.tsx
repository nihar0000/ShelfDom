/** Wanted entry fields (SPEC.md §4.7.9, FR-WANT-01): max price, distance, alerts, note. */
import { useState } from "react";
import { PRICE_MAX_CENTS, RADIUS_OPTIONS_KM, type RadiusKm } from "../../../shared/constants.ts";
import { WANTED_ALERT_MODE, type WantedAlertMode } from "../../../shared/enums.ts";
import { centsToInputValue, parseDollarsToCents } from "../../../shared/money.ts";
import { VALIDATION_MESSAGES } from "../../../shared/schemas/common.ts";
import { type MessageKey, t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Field } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Select } from "../ui/select.tsx";
import { Textarea } from "../ui/textarea.tsx";

export interface WantedValues {
  maxPriceCents: number | null;
  radiusKm: RadiusKm;
  alertMode: WantedAlertMode;
  note: string | null;
}

const ALERT_LABEL: Record<WantedAlertMode, MessageKey> = {
  instant: "wanted.alertInstant",
  in_app: "wanted.alertInApp",
  digest: "wanted.alertDigest",
};

export function WantedForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: WantedValues;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (values: WantedValues) => void;
  onCancel?: () => void;
}) {
  const [price, setPrice] = useState(
    initial.maxPriceCents === null ? "" : centsToInputValue(initial.maxPriceCents),
  );
  const [radius, setRadius] = useState<RadiusKm>(initial.radiusKm);
  const [alertMode, setAlertMode] = useState<WantedAlertMode>(initial.alertMode);
  const [note, setNote] = useState(initial.note ?? "");
  const [priceError, setPriceError] = useState<string | null>(null);
  const fieldErrors = isApiError(error) ? error.fieldErrors() : {};

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const cents = price.trim() === "" ? null : parseDollarsToCents(price);
        if (price.trim() !== "" && (cents === null || cents > PRICE_MAX_CENTS)) {
          setPriceError(VALIDATION_MESSAGES.askingPrice);
          return;
        }
        setPriceError(null);
        onSubmit({ maxPriceCents: cents, radiusKm: radius, alertMode, note: note.trim() || null });
      }}
    >
      <Field
        label={t("wanted.maxPrice")}
        description={t("wanted.maxPriceHelp")}
        error={priceError ?? fieldErrors.maxPriceCents ?? null}
      >
        {(control) => (
          <Input
            {...control}
            kind="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        )}
      </Field>
      <Field label={t("wanted.radius")}>
        {(control) => (
          <Select
            {...control}
            value={String(radius)}
            onValueChange={(value) => setRadius(Number(value) as RadiusKm)}
            options={RADIUS_OPTIONS_KM.map((km) => ({
              value: String(km),
              label: t("wanted.within", { km }),
            }))}
          />
        )}
      </Field>
      <RadioGroup
        legend={t("wanted.alertMode")}
        value={alertMode}
        onValueChange={(value) => setAlertMode(value as WantedAlertMode)}
        options={WANTED_ALERT_MODE.map((value) => ({ value, label: t(ALERT_LABEL[value]) }))}
      />
      <Field label={t("wanted.note")} error={fieldErrors.note ?? null}>
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
      {isApiError(error) && Object.keys(fieldErrors).length === 0 ? (
        <p role="alert" className="text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="flex justify-end gap-3">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("copy.cancel")}
          </Button>
        ) : null}
        <Button type="submit" loading={pending} loadingText={t("common.saving")}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
