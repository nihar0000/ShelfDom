/**
 * `/trades/:tradeId` (SPEC.md §2.1, FR-TRD-01 to 06): terms, the meetup
 * checklist with confirm and cancel, and the review once the trade is complete.
 */
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { Review, Trade } from "../../shared/schemas/trades.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { partyName } from "../components/domain/offer-card.tsx";
import { RatingInput, RatingStars } from "../components/domain/rating-stars.tsx";
import { TradeChecklist } from "../components/domain/trade-checklist.tsx";
import { WaxSeal } from "../components/domain/wax-seal.tsx";
import { ListSkeleton, QueryError } from "../components/layout/page-states.tsx";
import { Badge, type BadgeTone } from "../components/ui/badge.tsx";
import { Button, buttonClasses } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useCreateReview, useDeleteReview, usePatchReview, useTrade } from "../hooks/use-offers.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { formatPrice } from "../lib/format.ts";

const STATUS_TONE: Record<Trade["status"], BadgeTone> = {
  arranging: "info",
  completed: "success",
  cancelled: "outline",
  unconfirmed: "warning",
};

function ReviewForm({
  initial,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: Review | null;
  pending: boolean;
  error: unknown;
  onSubmit: (rating: number, comment: string) => void;
  onCancel?: () => void;
}) {
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [ratingError, setRatingError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (rating === null) {
          setRatingError(t("rating.label"));
          return;
        }
        onSubmit(rating, comment.trim());
      }}
    >
      <RatingInput
        value={rating}
        onChange={(value) => {
          setRating(value);
          setRatingError(null);
        }}
        error={ratingError}
      />
      <Field label={t("trade.reviewComment")}>
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        )}
      </Field>
      {isApiError(error) ? (
        <p role="alert" className="text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="flex justify-end gap-3">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("copy.cancel")}
          </Button>
        ) : null}
        <Button type="submit" loading={pending} loadingText={t("common.saving")}>
          {t("trade.reviewSubmit")}
        </Button>
      </div>
    </form>
  );
}

function ReviewSection({ trade }: { trade: Trade }) {
  const { toast } = useToast();
  const create = useCreateReview(trade.id);
  const review = trade.myReview;
  const patch = usePatchReview(review?.id ?? "");
  const remove = useDeleteReview(review?.id ?? "");
  const [editing, setEditing] = useState(false);
  if (!trade.canReview && !review) return null;
  const editable = review?.editableUntil ? Date.parse(review.editableUntil) > Date.now() : false;
  const rating = (value: number) => value as Review["rating"];

  return (
    <Card as="section" aria-labelledby="review-heading" className="flex flex-col gap-3 p-4">
      <h2 id="review-heading" className="font-display text-xl">
        {review ? t("trade.yourReview") : t("trade.reviewHeading")}
      </h2>
      {review && !editing ? (
        <>
          <RatingStars average={review.rating} />
          {review.comment ? <p className="whitespace-pre-line">{review.comment}</p> : null}
          {editable ? (
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t("trade.editReview")}
              </Button>
              <Button variant="ghost" loading={remove.isPending} onClick={() => remove.mutate()}>
                {t("trade.deleteReview")}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <ReviewForm
          initial={review}
          pending={create.isPending || patch.isPending}
          error={review ? patch.error : create.error}
          {...(review ? { onCancel: () => setEditing(false) } : {})}
          onSubmit={(value, comment) => {
            const done = () => {
              toast({ title: t("trade.reviewPosted"), tone: "success" });
              setEditing(false);
            };
            if (review)
              patch.mutate(
                { rating: rating(value), comment: comment || null },
                { onSuccess: done },
              );
            else
              create.mutate(
                { rating: rating(value), ...(comment ? { comment } : {}) },
                { onSuccess: done },
              );
          }}
        />
      )}
    </Card>
  );
}

export function TradePage() {
  const { tradeId = "" } = useParams();
  const trade = useTrade(tradeId);
  usePageTitle(trade.data?.copy.work.title ?? t("trade.title"));

  if (trade.isPending) return <ListSkeleton rows={3} />;
  if (trade.isError) {
    return isApiError(trade.error, "NOT_FOUND") ? (
      <EmptyState
        headingLevel="h1"
        title={t("trade.notFound")}
        description=""
        action={
          <Link to="/offers" className={buttonClasses("primary", "md", "no-underline")}>
            {t("offers.title")}
          </Link>
        }
      />
    ) : (
      <QueryError headingLevel="h1" error={trade.error} onRetry={() => void trade.refetch()} />
    );
  }

  const data = trade.data;
  const other = data.myRole === "seller" ? data.buyer : data.seller;
  const mineCopy = data.myRole === "seller" ? data.copy : data.swapCopy;
  const theirCopy = data.myRole === "seller" ? data.swapCopy : data.copy;
  const sealed = data.status === "arranging" || data.status === "completed";

  return (
    <>
      <meta name="robots" content="noindex" />
      <header className="mb-6 flex items-center gap-4">
        {sealed ? (
          <WaxSeal label={data.status === "completed" ? t("seal.completed") : t("seal.accepted")} />
        ) : null}
        <div className="flex flex-col gap-1">
          <h1 tabIndex={-1}>{data.copy.work.title}</h1>
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[data.status]}>{t(`trade.${data.status}`)}</Badge>
            <span>{t("trade.withHandle", { handle: partyName(other) })}</span>
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-4">
        <Card className="flex items-center gap-3 p-4">
          <BookCover
            title={data.copy.work.title}
            authors={data.copy.work.authors}
            cover={data.copy.work.cover}
            size="sm"
          />
          <p className="font-display text-lg">
            {data.kind === "cash"
              ? t("trade.amount", { price: formatPrice(data.amountCents ?? 0) })
              : t("trade.swap", {
                  mine: mineCopy?.work.title ?? "",
                  theirs: theirCopy?.work.title ?? "",
                })}
          </p>
        </Card>

        {data.conversationId ? (
          <div>
            <Link
              to={`/messages/${data.conversationId}`}
              className={buttonClasses("secondary", "md", "no-underline")}
            >
              {t("offers.openConversation")}
            </Link>
          </div>
        ) : null}

        {data.status === "arranging" ? <TradeChecklist trade={data} /> : null}
        <ReviewSection trade={data} />
      </div>
    </>
  );
}
