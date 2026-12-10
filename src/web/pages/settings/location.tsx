/** `/settings/location` (SPEC.md §2.6, §4.7.4): postal code and default radius. */
import { useState } from "react";
import { useOutletContext } from "react-router";
import { RADIUS_OPTIONS_KM, type RadiusKm } from "../../../shared/constants.ts";
import { POSTAL_CODE_REGEX, VALIDATION_MESSAGES } from "../../../shared/schemas/common.ts";
import type { Me } from "../../../shared/schemas/me.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Select } from "../../components/ui/select.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useUpdateMe } from "../../hooks/use-update-me.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { SettingsBackLink } from "./back-link.tsx";

export function LocationSettingsPage() {
  usePageTitle(t("locationSettings.title"));
  const user = useOutletContext<Me>();
  const update = useUpdateMe();
  const [postalCode, setPostalCode] = useState("");
  const [radius, setRadius] = useState<RadiusKm>(user.defaultRadiusKm);
  const [postalError, setPostalError] = useState<string | null>(null);

  const dirty = postalCode.trim() !== "" || radius !== user.defaultRadiusKm;

  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("settings.location")} />
      <form
        noValidate
        className="flex max-w-xl flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          const code = postalCode.trim();
          if (code && !POSTAL_CODE_REGEX.test(code)) {
            setPostalError(VALIDATION_MESSAGES.postalCode);
            return;
          }
          setPostalError(null);
          update.mutate(
            {
              ...(code ? { postalCode: code } : {}),
              ...(radius !== user.defaultRadiusKm ? { defaultRadiusKm: radius } : {}),
            },
            {
              onSuccess: () => setPostalCode(""),
              onError: (error) => {
                if (
                  isApiError(error, "POSTAL_CODE_INVALID") ||
                  isApiError(error, "REGION_NOT_AVAILABLE")
                ) {
                  setPostalError(error.message);
                }
              },
            },
          );
        }}
      >
        {user.areaLabel ? <p>{t("locationSettings.current", { area: user.areaLabel })}</p> : null}
        <Field
          label={t("locationSettings.postalCode")}
          description={t("locationSettings.postalCodeHelp")}
          error={postalError}
        >
          {(control) => (
            <Input
              autoComplete="postal-code"
              maxLength={7}
              className="uppercase"
              value={postalCode}
              onChange={(event) => setPostalCode(event.target.value)}
              {...control}
            />
          )}
        </Field>
        <Field label={t("locationSettings.radius")} description={t("locationSettings.radiusHelp")}>
          {(control) => (
            <Select
              {...control}
              value={String(radius)}
              onValueChange={(value) => setRadius(Number(value) as RadiusKm)}
              options={RADIUS_OPTIONS_KM.map((km) => ({
                value: String(km),
                label: t("locationSettings.radiusOption", { km }),
              }))}
            />
          )}
        </Field>
        {update.error && !postalError ? (
          <p role="alert" className="font-medium text-danger">
            {isApiError(update.error) ? update.error.message : t("errors.INTERNAL")}
          </p>
        ) : null}
        <Button
          type="submit"
          loading={update.isPending}
          loadingText={t("common.saving")}
          disabled={!dirty}
          className="self-start"
        >
          {t("settings.save")}
        </Button>
      </form>
    </>
  );
}
