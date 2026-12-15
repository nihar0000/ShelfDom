/**
 * `/scan` (SPEC.md §2.3.4, J2, FR-SCAN-01/02/13, E-2.1, E-2.6 to E-2.9):
 * photo notice, shelf name, capture or upload, then the upload and redirect to
 * the review screen.
 */
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router";
import type { Me } from "../../shared/schemas/me.ts";
import { SCAN_LABEL_MAX } from "../../shared/schemas/scans.ts";
import { ScanCamera } from "../components/domain/scan-camera.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { useScanQuota, useUploadScan } from "../hooks/use-scans.ts";
import { useSetMe } from "../hooks/use-session.ts";
import { t } from "../i18n/t.ts";
import { api, isApiError } from "../lib/api.ts";
import { formatLocalTime, resetsAtOf } from "../lib/format.ts";
import { ImageTooLargeError, prepareScanImage } from "../lib/image.ts";

function ScanNotice({ user }: { user: Me }) {
  const setMe = useSetMe();
  const acknowledge = useMutation({
    mutationFn: () => api("/me/scan-notice", { method: "POST" }),
    onSuccess: () => setMe({ ...user, scanNoticeAcknowledged: true }),
  });
  return (
    <Card
      as="section"
      className="flex max-w-xl flex-col gap-4 p-5"
      aria-labelledby="notice-heading"
    >
      <h2 id="notice-heading" className="font-display text-xl">
        {t("scan.noticeHeading")}
      </h2>
      <p>{t("scan.noticeBody")}</p>
      <p className="text-ink-muted">{t("scan.noticeFreeTier")}</p>
      {acknowledge.error ? (
        <p role="alert" className="text-danger">
          {isApiError(acknowledge.error) ? acknowledge.error.message : t("errors.INTERNAL")}
        </p>
      ) : null}
      <Button
        className="self-start"
        loading={acknowledge.isPending}
        onClick={() => acknowledge.mutate()}
      >
        {t("scan.noticeAccept")}
      </Button>
    </Card>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof ImageTooLargeError) return t("scan.tooLarge");
  if (!isApiError(error)) return t("scan.unreadable");
  const resetsAt = resetsAtOf(error.details);
  switch (error.code) {
    case "SCAN_QUOTA_EXCEEDED":
      return resetsAt ? error.message.replace("{time}", formatLocalTime(resetsAt)) : error.message;
    case "AI_BUDGET_EXHAUSTED":
      return t("scan.budgetExhausted", {
        resetTime: resetsAt ? formatLocalTime(resetsAt) : "midnight UTC",
      });
    case "AI_FAILED":
      return t("scan.failed");
    case "NETWORK":
      return t("scan.uploadInterrupted");
    default:
      return error.message;
  }
}

export function ScanPage() {
  usePageTitle(t("scan.title"));
  const user = useOutletContext<Me>();
  const navigate = useNavigate();
  const quota = useScanQuota();
  const upload = useUploadScan();
  const [shelfLabel, setShelfLabel] = useState(t("scan.shelfLabelDefault"));
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "preparing" | "reading">("idle");
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const label = shelfLabel.trim();
  const blockedByQuota =
    quota.data !== undefined &&
    (quota.data.usedToday >= quota.data.limit || !quota.data.globalAvailable);

  const send = async () => {
    if (!photo || !label) return;
    setError(null);
    try {
      setPhase("preparing");
      const image = await prepareScanImage(photo);
      setPhase("reading");
      const scan = await upload.mutateAsync({ image, shelfLabel: label });
      setPhoto(null);
      navigate(`/scan/${scan.id}`);
    } catch (caught) {
      setError(caught);
      void quota.refetch();
    } finally {
      setPhase("idle");
    }
  };

  const busy = phase !== "idle";
  const status =
    phase === "preparing" ? t("scan.preparing") : phase === "reading" ? t("scan.reading") : "";

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("scan.title")} subtitle={t("scan.subtitle")} />
      {!user.scanNoticeAcknowledged ? (
        <ScanNotice user={user} />
      ) : (
        <div className="flex max-w-2xl flex-col gap-6">
          {quota.data ? (
            <p className="text-ink-muted">
              {blockedByQuota && !quota.data.globalAvailable
                ? t("scan.budgetExhausted", { resetTime: formatLocalTime(quota.data.resetsAt) })
                : blockedByQuota
                  ? t("scan.quotaUsed", {
                      limit: quota.data.limit,
                      time: formatLocalTime(quota.data.resetsAt),
                    })
                  : t("scan.quotaLeft", {
                      left: quota.data.limit - quota.data.usedToday,
                      limit: quota.data.limit,
                    })}
            </p>
          ) : null}
          <Field label={t("scan.shelfLabel")} description={t("scan.shelfLabelHelp")} required>
            {(control) => (
              <Input
                {...control}
                maxLength={SCAN_LABEL_MAX}
                value={shelfLabel}
                onChange={(event) => setShelfLabel(event.target.value)}
                disabled={busy}
              />
            )}
          </Field>
          {photo && preview ? (
            <div className="flex flex-col gap-3">
              <img
                src={preview}
                alt={t("scan.previewAlt")}
                className="max-h-96 w-full rounded-md border border-border object-contain"
              />
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => void send()}
                  loading={busy}
                  loadingText={status}
                  disabled={!label || blockedByQuota}
                >
                  {error ? t("common.tryAgain") : t("scan.usePhoto")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setPhoto(null);
                    setError(null);
                  }}
                >
                  {t("scan.retake")}
                </Button>
              </div>
            </div>
          ) : (
            <ScanCamera onPhoto={setPhoto} disabled={busy || blockedByQuota} />
          )}
          <p role="status" aria-live="polite" className="text-ink">
            {status}
          </p>
          {error ? (
            <div role="alert" className="flex flex-col gap-2 rounded-md border border-danger p-4">
              <p className="font-medium text-ink">{errorMessage(error)}</p>
              <Link to="/add?tab=barcode" className="self-start">
                {t("scan.orBarcode")}
              </Link>
            </div>
          ) : null}
          {blockedByQuota ? (
            <Link
              to="/add?tab=barcode"
              className={buttonClasses("secondary", "md", "self-start no-underline")}
            >
              {t("scan.orBarcode")}
            </Link>
          ) : null}
        </div>
      )}
    </>
  );
}
