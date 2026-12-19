/**
 * `/settings/data` (SPEC.md §2.1, FR-PRIV-01, FR-PRIV-02, §6.11.6): download
 * my data and delete my account. Open to pending, member and suspended accounts.
 */
import { useState } from "react";
import { useOutletContext } from "react-router";
import type { Me } from "../../../shared/schemas/me.ts";
import { PageHeader } from "../../components/layout/page-header.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Dialog, DialogContent } from "../../components/ui/dialog.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { useToast } from "../../components/ui/toast.tsx";
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { useDeleteAccount, useExportData } from "../../hooks/use-privacy.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { SettingsBackLink } from "./back-link.tsx";

export function DataSettingsPage() {
  usePageTitle(t("dataSettings.title"));
  const user = useOutletContext<Me>();
  const exporter = useExportData(user.handle);
  const [deleting, setDeleting] = useState(false);
  const exportError = exporter.error
    ? isApiError(exporter.error)
      ? exporter.error.message
      : t("errors.INTERNAL")
    : null;

  return (
    <>
      <meta name="robots" content="noindex" />
      <SettingsBackLink />
      <PageHeader title={t("dataSettings.title")} />
      <div className="flex max-w-xl flex-col gap-4">
        <Card as="section" aria-labelledby="export-heading" className="flex flex-col gap-3 p-5">
          <h2 id="export-heading" className="text-xl">
            {t("dataSettings.exportHeading")}
          </h2>
          <p className="text-ink-muted">{t("dataSettings.exportBody")}</p>
          <Button
            variant="secondary"
            className="self-start"
            loading={exporter.isPending}
            onClick={() => exporter.mutate()}
          >
            {t("dataSettings.export")}
          </Button>
          {exportError ? (
            <p role="alert" className="font-medium text-danger">
              {exportError}
            </p>
          ) : null}
        </Card>
        <Card as="section" aria-labelledby="delete-heading" className="flex flex-col gap-3 p-5">
          <h2 id="delete-heading" className="text-xl">
            {t("dataSettings.deleteHeading")}
          </h2>
          <p className="text-ink-muted">{t("dataSettings.deleteBody")}</p>
          <Button variant="danger" className="self-start" onClick={() => setDeleting(true)}>
            {t("dataSettings.delete")}
          </Button>
        </Card>
      </div>
      {deleting ? <DeleteAccountDialog user={user} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}

function DeleteAccountDialog({ user, onClose }: { user: Me; onClose: () => void }) {
  const { toast } = useToast();
  const remove = useDeleteAccount();
  const [value, setValue] = useState("");
  const pending = user.status === "pending_onboarding" || !user.handle;
  const error = remove.error
    ? isApiError(remove.error)
      ? remove.error.message
      : t("errors.INTERNAL")
    : null;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t("dataSettings.confirmTitle")}
        description={t("dataSettings.confirmBody")}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            remove.mutate(value, {
              onSuccess: () => toast({ title: t("dataSettings.deleted"), tone: "success" }),
            });
          }}
        >
          <Field
            label={
              pending
                ? t("dataSettings.confirmEmail")
                : t("dataSettings.confirmHandle", { handle: user.handle ?? "" })
            }
            {...(error ? { error } : {})}
            required
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={value}
                onChange={(event) => setValue(event.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={remove.isPending}
              disabled={value.trim() === ""}
            >
              {t("dataSettings.deleteForever")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
