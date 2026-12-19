/** Confirm blocking a member (SPEC.md §5.5, FR-SAFE-03, R-6). */

import { useSetBlocked } from "../../hooks/use-safety.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { useToast } from "../ui/toast.tsx";

export function BlockDialog({
  handle,
  onClose,
  onBlocked,
}: {
  handle: string;
  onClose: () => void;
  onBlocked?: () => void;
}) {
  const { toast } = useToast();
  const block = useSetBlocked();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t("block.title", { handle: `@${handle}` })}
        description={t("block.description")}
      >
        {block.isError ? (
          <p role="alert" className="text-danger">
            {isApiError(block.error) ? block.error.message : t("errorBoundary.body")}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("copy.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={block.isPending}
            loadingText={t("common.saving")}
            onClick={() =>
              block.mutate(
                { handle, blocked: true },
                {
                  onSuccess: () => {
                    toast({ title: t("block.done", { handle: `@${handle}` }), tone: "success" });
                    onBlocked?.();
                    onClose();
                  },
                },
              )
            }
          >
            {t("block.confirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
