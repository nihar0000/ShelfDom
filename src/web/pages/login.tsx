/**
 * `/login` (SPEC.md §2.1, §2.3.1, E-1.10): Google or a one-time email link.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useSearchParams } from "react-router";
import { z } from "zod";
import { emailSchema } from "../../shared/schemas/common.ts";
import { Turnstile } from "../components/domain/turnstile.tsx";
import { AuthShell } from "../components/layout/auth-shell.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Spinner } from "../components/ui/spinner.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useConfig, useSession } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { api, isApiError } from "../lib/api.ts";
import { safeNext } from "../lib/next-path.ts";

const formSchema = z.object({ email: emailSchema });
type FormValues = z.input<typeof formSchema>;

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5">
      <path
        fill="#4285F4"
        d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8Z"
      />
      <path
        fill="#34A853"
        d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23Z"
      />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8l3.7-2.8Z" />
      <path
        fill="#EA4335"
        d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4Z"
      />
    </svg>
  );
}

export function LoginPage() {
  usePageTitle(t("login.title"));
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const session = useSession();
  const config = useConfig();
  const [token, setToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: "" },
  });

  const request = useMutation({
    mutationFn: (values: { email: string; turnstileToken: string }) =>
      api("/auth/magic-link", { method: "POST", body: { ...values, ...(next ? { next } : {}) } }),
    onSuccess: (_data, values) => setSentTo(values.email),
    onError: () => setTurnstileReset((value) => value + 1),
  });

  if (session.data) {
    return (
      <Navigate
        to={session.data.status === "pending_onboarding" ? "/onboarding" : (next ?? "/home")}
        replace
      />
    );
  }

  const onSubmit = form.handleSubmit((values) => {
    if (!token) return;
    request.mutate({ email: formSchema.parse(values).email, turnstileToken: token });
  });

  const requestError = request.error
    ? isApiError(request.error, "RATE_LIMITED")
      ? t("login.tooMany")
      : isApiError(request.error)
        ? request.error.message
        : t("errors.INTERNAL")
    : null;

  const googleHref = `/api/v1/auth/google/start${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <AuthShell>
      <meta name="robots" content="noindex" />
      {sentTo ? (
        <div className="flex flex-col gap-4" role="status">
          <h1 tabIndex={-1} className="text-3xl">
            {t("login.sentHeading")}
          </h1>
          <p>{t("login.sentBody", { email: sentTo })}</p>
          <p className="text-ink-muted text-sm">{t("login.sentTip")}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setSentTo(null);
              request.reset();
              form.reset();
            }}
          >
            {t("login.useDifferentEmail")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 tabIndex={-1} className="text-3xl">
              {t("login.heading")}
            </h1>
            <p className="text-ink-muted">{t("login.body")}</p>
          </div>
          <a
            href={googleHref}
            className={buttonClasses("secondary", "lg", "w-full gap-3 no-underline")}
          >
            <GoogleMark />
            {t("login.google")}
          </a>
          <div className="flex items-center gap-3 text-ink-muted text-sm">
            <span aria-hidden="true" className="h-px flex-1 bg-border" />
            <span>{t("login.or")}</span>
            <span aria-hidden="true" className="h-px flex-1 bg-border" />
          </div>
          <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field
              label={t("login.emailLabel")}
              required
              error={form.formState.errors.email?.message ?? null}
            >
              {(control) => <Input kind="email" {...control} {...form.register("email")} />}
            </Field>
            {config.data ? (
              <Turnstile
                siteKey={config.data.turnstileSiteKey}
                onToken={setToken}
                resetKey={turnstileReset}
              />
            ) : (
              <Spinner label={t("login.turnstileLoading")} size="sm" />
            )}
            {requestError ? (
              <p role="alert" className="font-medium text-danger">
                {requestError}
              </p>
            ) : null}
            <Button
              type="submit"
              size="lg"
              disabled={!token}
              loading={request.isPending}
              loadingText={t("login.sending")}
            >
              {t("login.emailSubmit")}
            </Button>
          </form>
          <p className="text-ink-muted text-sm">
            {t("login.legal")} <Link to="/terms">{t("onboarding.termsLink")}</Link> ·{" "}
            <Link to="/privacy">{t("onboarding.privacyLink")}</Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
