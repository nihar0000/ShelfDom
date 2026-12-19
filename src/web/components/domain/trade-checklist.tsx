/**
 * Trade checklist (SPEC.md §5.5, FR-TRD-02, FR-TRD-04, FR-SAFE-04): safety
 * steps, then confirm (with "add to my shelf") or cancel with a reason.
 */
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { TRADE_CANCEL_REASON, type TradeCancelReason } from "../../../shared/enums.ts";
import type { Trade } from "../../../shared/schemas/trades.ts";
import { useCancelTrade, useConfirmTrade } from "../../hooks/use-offers.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Card } from "../ui/card.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";
import { partyName } from "./offer-card.tsx";

const CHECKS = ["trade.check1", "trade.check2", "trade.check3", "trade.check4"] as const;

export function TradeChecklist({ trade }: { trade: Trade }) {
  const { toast } = useToast();
  const confirm = useConfirmTrade(trade.id);
  const cancel = useCancelTrade(trade.id);
  const [addToShelf, setAddToShelf] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState<TradeCancelReason | "">("");
  const [note, setNote] = useState("");
  const other = trade.myRole === "seller" ? trade.buyer : trade.seller;
  const iConfirmed =
    (trade.myRole === "seller" ? trade.sellerConfirmedAt : trade.buyerConfirmedAt) !== null;

  return (
    <Card as="section" aria-labelledby="checklist-heading" className="flex flex-col gap-4 p-4">
      <h2 id="checklist-heading" className="font-display text-xl">
        {t("trade.checklistHeading")}
      </h2>
      <ul className="flex flex-col gap-2">
        {CHECKS.map((key) => (
          <li key={key} className="flex items-start gap-2">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
            {t(key)}
          </li>
        ))}
      </ul>
      <Link to="/safety">{t("listing.safetyGuide")}</Link>

      {trade.canConfirm ? (
        <div className="flex flex-col gap-3 border-border border-t pt-4">
          <h3 className="font-display text-lg">{t("trade.confirmHeading")}</h3>
          <p className="text-ink-muted">{t("trade.confirmBody")}</p>
          <Checkbox
            label={t("trade.addToShelf")}
            checked={addToShelf}
            onCheckedChange={(checked) => setAddToShelf(checked === true)}
          />
          {confirm.isError ? (
            <p role="alert" className="text-danger">
              {isApiError(confirm.error) ? confirm.error.message : t("errorBoundary.body")}
            </p>
          ) : null}
          <div>
            <Button
              loading={confirm.isPending}
              loadingText={t("common.saving")}
              onClick={() =>
                confirm.mutate(addToShelf, {
                  onSuccess: (next) =>
                    toast({
                      title:
                        next.status === "completed"
                          ? t("trade.bothConfirmed")
                          : t("trade.confirmed", { handle: partyName(other) }),
                      tone: "success",
                    }),
                })
              }
            >
              {t("trade.confirm")}
            </Button>
          </div>
        </div>
      ) : iConfirmed && trade.status === "arranging" ? (
        <p role="status">{t("trade.confirmed", { handle: partyName(other) })}</p>
      ) : null}

      {trade.canCancel ? (
        <div>
          <Button variant="ghost" onClick={() => setCancelling(true)}>
            {t("trade.cancel")}
          </Button>
        </div>
      ) : null}

      {cancelling ? (
        <Dialog open onOpenChange={(open) => (open ? undefined : setCancelling(false))}>
          <DialogContent title={t("trade.cancelTitle")}>
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!reason) return;
                cancel.mutate(
                  { reason, ...(note.trim() ? { note: note.trim() } : {}) },
                  {
                    onSuccess: () => {
                      toast({ title: t("trade.cancelledToast"), tone: "success" });
                      setCancelling(false);
                    },
                  },
                );
              }}
            >
              <RadioGroup
                legend={t("trade.cancelReason")}
                value={reason}
                onValueChange={(value) => setReason(value as TradeCancelReason)}
                options={TRADE_CANCEL_REASON.map((value) => ({
                  value,
                  label: t(`trade.reason_${value}`),
                }))}
              />
              <Field label={t("trade.cancelNote")}>
                {(control) => (
                  <Textarea
                    {...control}
                    rows={3}
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                )}
              </Field>
              {cancel.isError ? (
                <p role="alert" className="text-danger">
                  {isApiError(cancel.error) ? cancel.error.message : t("errorBoundary.body")}
                </p>
              ) : null}
              <div className="flex justify-end gap-3">
                <Button type="button" variant="ghost" onClick={() => setCancelling(false)}>
                  {t("copy.cancel")}
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  disabled={!reason}
                  loading={cancel.isPending}
                  loadingText={t("common.saving")}
                >
                  {t("trade.cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}
