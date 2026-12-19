/**
 * Make an offer (SPEC.md §5.5, FR-OFF-01, FR-OFF-11): cash with a $ amount, or
 * a swap for one of the member's available books, plus an optional message.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { parseDollarsToCents } from "../../../shared/money.ts";
import type { Listing } from "../../../shared/schemas/listings.ts";
import { useLibrary } from "../../hooks/use-library.ts";
import { useCreateOffer } from "../../hooks/use-offers.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { formatPrice } from "../../lib/format.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Select } from "../ui/select.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";

export function OfferComposer({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const create = useCreateOffer();
  const [kind, setKind] = useState<"cash" | "swap">("cash");
  const [amount, setAmount] = useState("");
  const [swapCopyId, setSwapCopyId] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const library = useLibrary({ sort: "title", availability: "available" });
  const swapCopies = library.data?.pages.flatMap((page) => page.items) ?? [];

  const submit = () => {
    const next: Record<string, string> = {};
    const cents = kind === "cash" ? parseDollarsToCents(amount) : null;
    if (kind === "cash" && cents === null) next.amountCents = t("errors.VALIDATION_FAILED");
    if (kind === "swap" && !swapCopyId) next.swapCopyId = t("offers.swapHelp");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    create.mutate(
      {
        copyId: listing.copyId,
        kind,
        ...(kind === "cash" && cents !== null ? { amountCents: cents } : {}),
        ...(kind === "swap" ? { swapCopyId } : {}),
        ...(message.trim() ? { message: message.trim() } : {}),
      },
      {
        onSuccess: (offer) => {
          toast({
            title: t("offers.sentToast", { handle: `@${listing.seller.handle}` }),
            tone: "success",
          });
          onClose();
          void navigate(`/offers/${offer.id}`);
        },
        onError: (error) =>
          setErrors(
            isApiError(error)
              ? { ...error.fieldErrors(), form: error.message }
              : { form: t("errorBoundary.body") },
          ),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t("offers.composerTitle")}
        description={t("offers.composerFor", { title: listing.work.title })}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <RadioGroup
            legend={t("offers.kind")}
            value={kind}
            onValueChange={(value) => setKind(value as "cash" | "swap")}
            options={[
              { value: "cash", label: t("offers.kindCash") },
              { value: "swap", label: t("offers.kindSwap") },
            ]}
          />
          {kind === "cash" ? (
            <Field
              label={t("offers.amount")}
              required
              description={
                listing.kind === "for_sale" && listing.priceCents !== null
                  ? t("offers.amountHelp", { price: formatPrice(listing.priceCents) })
                  : t("offers.amountHelpOpen")
              }
              error={errors.amountCents ?? null}
            >
              {(control) => (
                <Input
                  {...control}
                  kind="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              )}
            </Field>
          ) : swapCopies.length === 0 && !library.isPending ? (
            <p>{t("offers.noSwapCopies")}</p>
          ) : (
            <Field
              label={t("offers.swapCopy")}
              required
              description={t("offers.swapHelp")}
              error={errors.swapCopyId ?? null}
            >
              {(control) => (
                <Select
                  {...control}
                  value={swapCopyId}
                  onValueChange={setSwapCopyId}
                  placeholder={t("offers.swapCopy")}
                  options={swapCopies.map((copy) => ({ value: copy.id, label: copy.work.title }))}
                />
              )}
            </Field>
          )}
          <Field label={t("offers.message")} error={errors.message ?? null}>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            )}
          </Field>
          {errors.form ? (
            <p role="alert" className="text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button type="submit" loading={create.isPending} loadingText={t("common.saving")}>
              {t("offers.send")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
