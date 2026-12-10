/**
 * `/auth/verify` (SPEC.md §6.2, FR-AUTH-06, E-1.1, E-1.2): the token arrives in
 * the URL fragment, is removed from the address bar at once, and is only used
 * after a tap (a POST), so link scanners can't spend it.
 */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  type MagicLinkVerifyResponse,
  magicLinkVerifyResponseSchema,
} from "../../shared/schemas/auth.ts";
import { AuthShell } from "../components/layout/auth-shell.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useSetMe } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { api, isApiError } from "../lib/api.ts";
import { safeNext } from "../lib/next-path.ts";

/** Read and strip `#token=…&next=…` once, on first render. */
function takeFragment(): { token: string | null; next: string | null } {
  if (typeof window === "undefined") return { token: null, next: null };
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (window.location.hash) {
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
  }
  return { token: params.get("token"), next: safeNext(params.get("next")) };
}

export function AuthVerifyPage() {
  usePageTitle(t("verify.title"));
  const [fragment] = useState(takeFragment);
  const navigate = useNavigate();
  const setMe = useSetMe();

  const verify = useMutation({
    mutationFn: (token: string) =>
      api<MagicLinkVerifyResponse>("/auth/magic-link/verify", {
        method: "POST",
        body: { token },
        schema: magicLinkVerifyResponseSchema,
      }),
    onSuccess: ({ user, next }) => {
      setMe(user);
      navigate(next === "/onboarding" ? next : (fragment.next ?? next), { replace: true });
    },
  });

  const expired =
    !fragment.token ||
    isApiError(verify.error, "TOKEN_INVALID") ||
    isApiError(verify.error, "VALIDATION_FAILED");

  return (
    <AuthShell>
      <meta name="robots" content="noindex" />
      {expired ? (
        <div className="flex flex-col gap-4">
          <h1 tabIndex={-1} className="text-3xl">
            {t("verify.expiredHeading")}
          </h1>
          <p>{t("verify.expiredBody")}</p>
          <Link to="/login" className={buttonClasses("primary", "lg", "no-underline")}>
            {t("verify.requestNew")}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <h1 tabIndex={-1} className="text-3xl">
            {t("verify.heading")}
          </h1>
          <p>{t("verify.body")}</p>
          {verify.error ? (
            <p role="alert" className="font-medium text-danger">
              {isApiError(verify.error) ? verify.error.message : t("errors.INTERNAL")}
            </p>
          ) : null}
          <Button
            size="lg"
            loading={verify.isPending || verify.isSuccess}
            loadingText={t("verify.signingIn")}
            onClick={() => fragment.token && verify.mutate(fragment.token)}
          >
            {t("verify.submit")}
          </Button>
        </div>
      )}
    </AuthShell>
  );
}
