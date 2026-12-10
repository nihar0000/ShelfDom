/** `/auth/error` (SPEC.md §4.7.3, E-1.3): Google sign-in failures. */
import { Link, useSearchParams } from "react-router";
import { AuthShell } from "../components/layout/auth-shell.tsx";
import { buttonClasses } from "../components/ui/button.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";

export function AuthErrorPage() {
  usePageTitle(t("authError.title"));
  const [params] = useSearchParams();
  const unverified = params.get("reason") === "email_unverified";
  return (
    <AuthShell>
      <meta name="robots" content="noindex" />
      <div className="flex flex-col gap-4">
        <h1 tabIndex={-1} className="text-3xl">
          {unverified ? t("authError.unverifiedHeading") : t("authError.oauthFailedHeading")}
        </h1>
        <p>{unverified ? t("authError.unverifiedBody") : t("authError.oauthFailedBody")}</p>
        <Link to="/login" className={buttonClasses("primary", "lg", "no-underline")}>
          {t("authError.backToSignIn")}
        </Link>
      </div>
    </AuthShell>
  );
}
