/**
 * `/onboarding/quebec` (SPEC.md §2.1, FR-ONB-04, E-1.6): the waitlist while
 * Quebec sign-ups are closed. The account stays pending.
 */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { VALIDATION_MESSAGES } from "../../shared/schemas/common.ts";
import { AuthShell } from "../components/layout/auth-shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useConfig, useSignOut } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { api, isApiError } from "../lib/api.ts";

export function OnboardingQuebecPage() {
  usePageTitle(t("quebec.title"));
  const location = useLocation();
  const config = useConfig();
  const signOut = useSignOut("device");
  const initial = (location.state as { postalCode?: unknown } | null)?.postalCode;
  const [postalCode, setPostalCode] = useState(typeof initial === "string" ? initial : "");
  const [consent, setConsent] = useState(false);
  const join = useMutation({
    mutationFn: () => api("/me/waitlist", { method: "POST", body: { postalCode, consent: true } }),
  });

  if (config.data?.quebecSignupsEnabled) return <Navigate to="/onboarding" replace />;

  const fieldError = isApiError(join.error, "VALIDATION_FAILED")
    ? VALIDATION_MESSAGES.postalCode
    : null;

  return (
    <AuthShell>
      <meta name="robots" content="noindex" />
      {join.isSuccess ? (
        <div className="flex flex-col gap-4" role="status">
          <h1 tabIndex={-1} className="text-3xl">
            {t("quebec.joinedHeading")}
          </h1>
          <p>{t("quebec.joinedBody")}</p>
          <Button variant="secondary" loading={signOut.isPending} onClick={() => signOut.mutate()}>
            {t("avatar.signOut")}
          </Button>
        </div>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (consent) join.mutate();
          }}
        >
          <h1 tabIndex={-1} className="text-3xl">
            {t("quebec.heading")}
          </h1>
          <p>{t("quebec.body")}</p>
          <Field label={t("onboarding.postalCode")} required error={fieldError}>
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
          <Checkbox label={t("quebec.consent")} checked={consent} onCheckedChange={setConsent} />
          {join.error && !fieldError ? (
            <p role="alert" className="font-medium text-danger">
              {isApiError(join.error) ? join.error.message : t("errors.INTERNAL")}
            </p>
          ) : null}
          <Button
            type="submit"
            size="lg"
            disabled={!consent || !postalCode.trim()}
            loading={join.isPending}
          >
            {t("quebec.submit")}
          </Button>
          <p className="text-sm">
            {t("quebec.differentCode")} <Link to="/onboarding">{t("quebec.backToSetup")}</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
