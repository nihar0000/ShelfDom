/**
 * `/onboarding` (SPEC.md §2.3.2, §2.6, FR-ONB-01 to 06, E-1.5 to E-1.8).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import type { z } from "zod";
import { VALIDATION_MESSAGES } from "../../shared/schemas/common.ts";
import {
  type FsaResponse,
  fsaResponseSchema,
  handleAvailableResponseSchema,
  handleBase,
  type Me,
  meSchema,
  onboardingRequestSchema,
} from "../../shared/schemas/me.ts";
import { HandleSuggestions } from "../components/domain/handle-suggestions.tsx";
import { AuthShell } from "../components/layout/auth-shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { Checkbox } from "../components/ui/checkbox.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useConfig, useSetMe } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { api, isApiError } from "../lib/api.ts";

const formSchema = onboardingRequestSchema.omit({ termsVersion: true, privacyVersion: true });
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

export function OnboardingPage() {
  usePageTitle(t("onboarding.title"));
  const navigate = useNavigate();
  const setMe = useSetMe();
  const config = useConfig();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [handleAvailable, setHandleAvailable] = useState<string | null>(null);
  const [area, setArea] = useState<FsaResponse | null>(null);
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: { displayName: "", handle: "", postalCode: "", marketingOptIn: false },
  });
  const { errors } = form.formState;

  async function checkHandle(handle: string): Promise<void> {
    if (!/^[a-z0-9_]{3,20}$/.test(handle)) return;
    try {
      const result = await api(`/me/handle-available?handle=${encodeURIComponent(handle)}`, {
        schema: handleAvailableResponseSchema,
      });
      setSuggestions(result.suggestions);
      setHandleAvailable(result.available ? handle : null);
      if (result.available) form.clearErrors("handle");
      else form.setError("handle", { message: VALIDATION_MESSAGES.handleTaken });
    } catch {
      // Availability is advisory; the server checks again on submit.
    }
  }

  async function onDisplayNameBlur(): Promise<void> {
    const name = form.getValues("displayName").trim();
    if (name.length < 2 || form.getFieldState("handle").isDirty) return;
    const base = handleBase(name);
    form.setValue("handle", base);
    await checkHandle(base);
  }

  async function onPostalBlur(): Promise<void> {
    const value = form.getValues("postalCode").trim();
    setArea(null);
    if (!value || !(await form.trigger("postalCode"))) return;
    try {
      setArea(await api(`/geo/fsa/${encodeURIComponent(value)}`, { schema: fsaResponseSchema }));
    } catch (error) {
      if (isApiError(error, "FSA_NOT_FOUND") || isApiError(error, "POSTAL_CODE_INVALID")) {
        form.setError("postalCode", { message: t("errors.POSTAL_CODE_INVALID") });
      }
    }
  }

  const submit = useMutation({
    mutationFn: (values: FormOutput) =>
      api<Me>("/me/onboarding", {
        method: "POST",
        schema: meSchema,
        body: {
          ...values,
          termsVersion: config.data?.legal.termsVersion ?? "",
          privacyVersion: config.data?.legal.privacyVersion ?? "",
        },
      }),
    onSuccess: (me) => {
      setMe(me);
      navigate("/home", { replace: true });
    },
    onError: (error, values) => {
      if (isApiError(error, "REGION_NOT_AVAILABLE")) {
        navigate("/onboarding/quebec", { state: { postalCode: values.postalCode } });
      } else if (isApiError(error, "HANDLE_TAKEN")) {
        const details = error.details as { suggestions?: string[] } | undefined;
        setSuggestions(details?.suggestions ?? []);
        setHandleAvailable(null);
        form.setError("handle", { message: error.message }, { shouldFocus: true });
      } else if (isApiError(error, "POSTAL_CODE_INVALID")) {
        form.setError("postalCode", { message: error.message }, { shouldFocus: true });
      } else if (isApiError(error, "TERMS_VERSION_STALE")) {
        void config.refetch();
      } else if (isApiError(error, "VALIDATION_FAILED")) {
        for (const [path, message] of Object.entries(error.fieldErrors())) {
          if (path in formSchema.shape) form.setError(path as keyof FormInput, { message });
        }
      }
    },
  });

  const generalError =
    submit.error &&
    !isApiError(submit.error, "HANDLE_TAKEN") &&
    !isApiError(submit.error, "POSTAL_CODE_INVALID") &&
    !isApiError(submit.error, "VALIDATION_FAILED") &&
    !isApiError(submit.error, "REGION_NOT_AVAILABLE")
      ? isApiError(submit.error)
        ? submit.error.message
        : t("errors.INTERNAL")
      : null;

  return (
    <AuthShell>
      <meta name="robots" content="noindex" />
      <form
        noValidate
        onSubmit={form.handleSubmit((values) => submit.mutate(values))}
        className="flex flex-col gap-5"
      >
        <div className="flex flex-col gap-2">
          <h1 tabIndex={-1} className="text-3xl">
            {t("onboarding.heading")}
          </h1>
          <p className="text-ink-muted">{t("onboarding.body")}</p>
        </div>

        <Field
          label={t("onboarding.displayName")}
          description={t("onboarding.displayNameHelp")}
          required
          error={errors.displayName?.message ?? null}
        >
          {(control) => (
            <Input
              autoComplete="nickname"
              maxLength={40}
              {...control}
              {...form.register("displayName", { onBlur: onDisplayNameBlur })}
            />
          )}
        </Field>

        <div className="flex flex-col gap-2">
          <Field
            label={t("onboarding.handle")}
            description={t("onboarding.handleHelp")}
            required
            error={errors.handle?.message ?? null}
          >
            {(control) => (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-ink-muted"
                >
                  @
                </span>
                <Input
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={20}
                  className="ps-7"
                  {...control}
                  {...form.register("handle", {
                    onChange: () => setHandleAvailable(null),
                    onBlur: (event) =>
                      void checkHandle(String(event.target.value).trim().toLowerCase()),
                  })}
                />
              </div>
            )}
          </Field>
          {handleAvailable ? (
            <p role="status" className="text-sm text-success">
              {t("onboarding.handleAvailable", { handle: handleAvailable })}
            </p>
          ) : null}
          <HandleSuggestions
            suggestions={suggestions}
            onPick={(handle) => {
              form.setValue("handle", handle, { shouldDirty: true, shouldValidate: true });
              void checkHandle(handle);
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Field
            label={t("onboarding.postalCode")}
            description={t("onboarding.postalCodeHelp")}
            required
            error={errors.postalCode?.message ?? null}
          >
            {(control) => (
              <Input
                autoComplete="postal-code"
                autoCapitalize="characters"
                maxLength={7}
                className="uppercase"
                {...control}
                {...form.register("postalCode", { onBlur: onPostalBlur })}
              />
            )}
          </Field>
          {area ? (
            <p role="status" className="text-ink-muted text-sm">
              {t("onboarding.area", { area: area.areaLabel })}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          <Controller
            control={form.control}
            name="ageAttested"
            render={({ field, fieldState }) => (
              <div className="flex flex-col gap-1">
                <Checkbox
                  label={t("onboarding.ageAttested")}
                  required
                  checked={field.value === true}
                  onCheckedChange={(checked) => field.onChange(checked ? true : undefined)}
                  invalid={Boolean(fieldState.error)}
                />
                {fieldState.error ? (
                  <p className="font-medium text-danger text-sm">{fieldState.error.message}</p>
                ) : null}
              </div>
            )}
          />
          <Controller
            control={form.control}
            name="acceptTerms"
            render={({ field, fieldState }) => (
              <div className="flex flex-col gap-1">
                <Checkbox
                  label={`${t("onboarding.acceptTermsPrefix")} ${t("onboarding.termsLink")} ${t("onboarding.and")} ${t("onboarding.privacyLink")}`}
                  required
                  checked={field.value === true}
                  onCheckedChange={(checked) => field.onChange(checked ? true : undefined)}
                  invalid={Boolean(fieldState.error)}
                />
                <p className="ms-9 text-sm">
                  <Link to="/terms" target="_blank">
                    {t("onboarding.termsLink")}
                  </Link>{" "}
                  ·{" "}
                  <Link to="/privacy" target="_blank">
                    {t("onboarding.privacyLink")}
                  </Link>
                </p>
                {fieldState.error ? (
                  <p className="font-medium text-danger text-sm">{fieldState.error.message}</p>
                ) : null}
              </div>
            )}
          />
          <Controller
            control={form.control}
            name="marketingOptIn"
            render={({ field }) => (
              <Checkbox
                label={t("onboarding.marketing")}
                checked={field.value === true}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </div>

        {generalError ? (
          <p role="alert" className="font-medium text-danger">
            {generalError}
          </p>
        ) : null}
        <Button
          type="submit"
          size="lg"
          loading={submit.isPending}
          loadingText={t("onboarding.submitting")}
          disabled={!config.data}
        >
          {t("onboarding.submit")}
        </Button>
      </form>
    </AuthShell>
  );
}
