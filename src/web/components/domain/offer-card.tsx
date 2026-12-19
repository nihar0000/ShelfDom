/**
 * Offer summary and actions (SPEC.md §5.5, FR-OFF-05 to 10, §2.5). Actions
 * shown follow the server flags: `canRespond` (accept, decline, counter) and
 * `canWithdraw`.
 */
import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { formatDisplayDate } from "../../../shared/dates.ts";
import { OFFER_DECLINE_REASON, type OfferDeclineReason } from "../../../shared/enums.ts";
import { parseDollarsToCents } from "../../../shared/money.ts";
import type { UserOrFormer } from "../../../shared/schemas/me.ts";
import type { Offer } from "../../../shared/schemas/offers.ts";
import { type OfferAction, useOfferAction } from "../../hooks/use-offers.ts";
import { t } from "../../i18n/t.ts";
import { isApiError } from "../../lib/api.ts";
import { formatPrice } from "../../lib/format.ts";
import { Badge, type BadgeTone } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Card } from "../ui/card.tsx";
import { Dialog, DialogContent } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { RadioGroup } from "../ui/radio-group.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { useToast } from "../ui/toast.tsx";
import { BookCover } from "./book-cover.tsx";

export function partyName(user: UserOrFormer): string {
  return user.handle ? `@${user.handle}` : user.displayName;
}

const STATUS_TONE: Record<Offer["status"], BadgeTone> = {
  pending: "info",
  countered: "outline",
  accepted: "success",
  declined: "danger",
  withdrawn: "outline",
  expired: "outline",
  superseded: "warning",
};

export function offerTerms(offer: Offer): string {
  return offer.kind === "swap"
    ? t("offers.swapFor", { title: offer.swapCopy?.work.title ?? "" })
    : formatPrice(offer.amountCents ?? 0);
}

/** `me` decides whether the other party is shown as "From" or "To". */
export function OfferCard({ offer, me, link }: { offer: Offer; me: string; link?: boolean }) {
  const incoming = offer.recipientId === me;
  const other = offer.buyer.id === me ? offer.seller : offer.buyer;
  const body = (
    <>
      <BookCover
        title={offer.copy.work.title}
        authors={offer.copy.work.authors}
        cover={offer.copy.work.cover}
        size="sm"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-1 font-semibold">{offer.copy.work.title}</span>
        <span className="flex items-center gap-1.5 font-display text-lg">
          {offer.kind === "swap" ? <ArrowLeftRight aria-hidden="true" className="size-4" /> : null}
          {offerTerms(offer)}
        </span>
        <span className="text-ink-muted text-sm">
          {incoming
            ? t("offers.from", { handle: partyName(other) })
            : t("offers.to", { handle: partyName(other) })}
          {" · "}
          {t("offers.round", { round: offer.round })}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[offer.status]}>{t(`offers.status_${offer.status}`)}</Badge>
          {offer.status === "pending" ? (
            <span className="text-ink-muted text-xs">
              {t("offers.expires", {
                date: formatDisplayDate(Date.parse(offer.expiresAt), Date.now()),
              })}
            </span>
          ) : null}
        </span>
        {offer.message ? <p className="whitespace-pre-line text-sm">{offer.message}</p> : null}
      </div>
    </>
  );
  return link ? (
    <Card as="li" className="p-0">
      <Link
        to={`/offers/${offer.id}`}
        className="flex gap-3 p-3 text-ink no-underline hover:bg-surface-2"
      >
        {body}
      </Link>
    </Card>
  ) : (
    <Card className="flex gap-3 p-3">{body}</Card>
  );
}

type DialogKind = "accept" | "decline" | "counter" | "withdraw" | null;

export function OfferActions({
  offer,
  onDone,
}: {
  offer: Offer;
  onDone: (result: { offerId: string; tradeId: string | null }) => void;
}) {
  const { toast } = useToast();
  const action = useOfferAction(offer.id);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [reason, setReason] = useState<OfferDeclineReason | "">("");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const other = offer.proposerId === offer.buyer.id ? offer.buyer : offer.seller;

  if (!offer.canRespond && !offer.canWithdraw) return null;

  const run = (act: OfferAction, success: string) =>
    action.mutate(act, {
      onSuccess: (result) => {
        toast({ title: success, tone: "success" });
        setDialog(null);
        onDone(result);
      },
      onError: (err) => {
        const fields = isApiError(err) ? err.fieldErrors() : {};
        setError(fields.amountCents ?? (isApiError(err) ? err.message : t("errorBoundary.body")));
      },
    });

  const open = (kind: DialogKind) => {
    setError(null);
    setDialog(kind);
  };
  const close = () => setDialog(null);

  return (
    <div className="flex flex-wrap gap-3">
      {offer.canRespond ? (
        <>
          <Button onClick={() => open("accept")}>{t("offers.accept")}</Button>
          {offer.countersRemaining > 0 ? (
            <Button variant="secondary" onClick={() => open("counter")}>
              {t("offers.counter")}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => open("decline")}>
            {t("offers.decline")}
          </Button>
        </>
      ) : null}
      {offer.canWithdraw ? (
        <Button variant="ghost" onClick={() => open("withdraw")}>
          {t("offers.withdraw")}
        </Button>
      ) : null}
      {offer.canRespond && offer.kind === "cash" ? (
        <span className="self-center text-ink-muted text-sm">
          {offer.countersRemaining > 0
            ? t("offers.countersLeft", { count: offer.countersRemaining })
            : t("offers.noCounters")}
        </span>
      ) : null}

      {dialog ? (
        <Dialog open onOpenChange={(isOpen) => (isOpen ? undefined : close())}>
          <DialogContent
            title={
              dialog === "accept"
                ? t("offers.acceptTitle")
                : dialog === "decline"
                  ? t("offers.declineTitle")
                  : dialog === "counter"
                    ? t("offers.counterTitle")
                    : t("offers.withdrawTitle")
            }
            {...(dialog === "accept"
              ? { description: t("offers.acceptBody", { handle: partyName(other) }) }
              : dialog === "withdraw"
                ? { description: t("offers.withdrawBody") }
                : {})}
          >
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                setError(null);
                if (dialog === "accept") run({ action: "accept" }, t("offers.accepted"));
                else if (dialog === "withdraw") run({ action: "withdraw" }, t("offers.withdrawn"));
                else if (dialog === "decline")
                  run({ action: "decline", ...(reason ? { reason } : {}) }, t("offers.declined"));
                else {
                  const cents = parseDollarsToCents(amount);
                  if (cents === null) {
                    setError(t("errors.VALIDATION_FAILED"));
                    return;
                  }
                  run(
                    {
                      action: "counter",
                      input: {
                        amountCents: cents,
                        ...(message.trim() ? { message: message.trim() } : {}),
                      },
                    },
                    t("offers.countered"),
                  );
                }
              }}
            >
              {dialog === "decline" ? (
                <RadioGroup
                  legend={t("offers.declineReason")}
                  value={reason}
                  onValueChange={(value) => setReason(value as OfferDeclineReason)}
                  options={OFFER_DECLINE_REASON.filter((value) => value !== "unavailable").map(
                    (value) => ({ value, label: t(`offers.reason_${value}`) }),
                  )}
                />
              ) : null}
              {dialog === "counter" ? (
                <>
                  <Field label={t("offers.amount")} required error={error}>
                    {(control) => (
                      <Input
                        {...control}
                        kind="numeric"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    )}
                  </Field>
                  <Field label={t("offers.message")}>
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
                </>
              ) : null}
              {error && dialog !== "counter" ? (
                <p role="alert" className="text-danger">
                  {error}
                </p>
              ) : null}
              <div className="flex justify-end gap-3">
                <Button type="button" variant="ghost" onClick={close}>
                  {t("copy.cancel")}
                </Button>
                <Button
                  type="submit"
                  variant={dialog === "decline" || dialog === "withdraw" ? "danger" : "primary"}
                  loading={action.isPending}
                  loadingText={t("common.saving")}
                >
                  {dialog === "accept"
                    ? t("offers.accept")
                    : dialog === "decline"
                      ? t("offers.decline")
                      : dialog === "counter"
                        ? t("offers.counter")
                        : t("offers.withdraw")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
