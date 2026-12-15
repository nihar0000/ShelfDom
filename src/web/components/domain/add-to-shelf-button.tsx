/** "Add to my shelf" (SPEC.md §4.7.7, FR-LIB-08): creates a private copy and confirms duplicates. */
import { Plus } from "lucide-react";
import type { Work } from "../../../shared/schemas/books.ts";
import { useCreateCopy } from "../../hooks/use-library.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { useToast } from "../ui/toast.tsx";

export interface AddToShelfButtonProps {
  work: Work;
  editionId?: string;
  addedVia: "barcode" | "search";
  label?: string;
  size?: "sm" | "md";
}

export function AddToShelfButton({
  work,
  editionId,
  addedVia,
  label,
  size = "sm",
}: AddToShelfButtonProps) {
  const create = useCreateCopy();
  const { toast } = useToast();
  return (
    <Button
      size={size}
      icon={<Plus className="size-4" />}
      loading={create.isPending}
      loadingText={t("add.adding")}
      onClick={() =>
        create.mutate(
          { workId: work.id, addedVia, ...(editionId ? { editionId } : {}) },
          {
            onSuccess: (result) =>
              toast({
                title: result.duplicateOf
                  ? t("add.duplicateTitle", { title: work.title })
                  : t("add.addedTitle", { title: work.title }),
                tone: "success",
              }),
            onError: (error) =>
              toast({
                title: isApiError(error) ? error.message : t("errors.INTERNAL"),
                tone: "error",
              }),
          },
        )
      }
    >
      {label ?? t("add.add")}
    </Button>
  );
}
