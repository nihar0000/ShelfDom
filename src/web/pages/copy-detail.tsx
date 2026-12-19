/**
 * `/library/:copyId` (SPEC.md FR-LIB-02 to FR-LIB-04, FR-LIB-06, FR-LIB-09):
 * cover, details, location, status, demand, offers and lending panels, with
 * edit and remove actions, and the lending panel (FR-LOAN-01, FR-LOAN-05).
 */
import { BookUp, MapPin, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import { z } from "zod";
import { PRICE_MAX_CENTS } from "../../shared/constants.ts";
import { formatDisplayDate } from "../../shared/dates.ts";
import {
  COPY_CONDITION,
  COPY_VISIBILITY,
  type CopyCondition,
  type CopyVisibility,
} from "../../shared/enums.ts";
import { centsToInputValue, parseDollarsToCents } from "../../shared/money.ts";
import type { Copy, CopyDetail, PatchCopyInput } from "../../shared/schemas/library.ts";
import { loanSchema } from "../../shared/schemas/loans.ts";
import type { Me } from "../../shared/schemas/me.ts";
import { offerSchema } from "../../shared/schemas/offers.ts";
import { BookCover } from "../components/domain/book-cover.tsx";
import { ConditionBadge } from "../components/domain/condition-badge.tsx";
import { DemandMeter } from "../components/domain/demand-meter.tsx";
import { LendDialog } from "../components/domain/lend-dialog.tsx";
import { LoanRow } from "../components/domain/loan-row.tsx";
import { OfferCard } from "../components/domain/offer-card.tsx";
import { PriceTag } from "../components/domain/price-tag.tsx";
import { requestPushPrompt } from "../components/domain/push-prompt.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Badge } from "../components/ui/badge.tsx";
import { Button } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Dialog, DialogContent } from "../components/ui/dialog.tsx";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { ErrorState } from "../components/ui/error-state.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Select } from "../components/ui/select.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Switch } from "../components/ui/switch.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { useToast } from "../components/ui/toast.tsx";
import { useCopy, useCopyDemand, usePatchCopy, useRemoveCopy } from "../hooks/use-library.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { byline, conditionLabel, visibilityLabel } from "../lib/format.ts";

const NO_CONDITION = "none";

function EditCopyDialog({ copy, onClose }: { copy: Copy; onClose: () => void }) {
  const { toast } = useToast();
  const patch = usePatchCopy(copy.id);
  const [visibility, setVisibility] = useState<CopyVisibility>(copy.visibility);
  const [condition, setCondition] = useState<CopyCondition | typeof NO_CONDITION>(
    copy.condition ?? NO_CONDITION,
  );
  const [price, setPrice] = useState(
    copy.askingPriceCents === null ? "" : centsToInputValue(copy.askingPriceCents),
  );
  const [notes, setNotes] = useState(copy.sellerNotes ?? "");
  const [location, setLocation] = useState(copy.locationHint ?? "");
  const [hidden, setHidden] = useState(copy.hiddenFromProfile);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = () => {
    const next: Record<string, string> = {};
    const cents = price.trim() === "" ? null : parseDollarsToCents(price);
    if (price.trim() !== "" && (cents === null || cents > PRICE_MAX_CENTS))
      next.askingPriceCents = t("copy.priceInvalid");
    const conditionValue = condition === NO_CONDITION ? null : condition;
    if (visibility !== "private" && conditionValue === null)
      next.condition = t("errors.CONDITION_REQUIRED");
    if (visibility === "for_sale" && cents === null && !next.askingPriceCents)
      next.askingPriceCents = t("errors.PRICE_REQUIRED");
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const body: PatchCopyInput = {
      ...(visibility !== copy.visibility ? { visibility } : {}),
      ...(conditionValue !== copy.condition ? { condition: conditionValue } : {}),
      ...(cents !== copy.askingPriceCents ? { askingPriceCents: cents } : {}),
      ...(notes.trim() !== (copy.sellerNotes ?? "") ? { sellerNotes: notes.trim() || null } : {}),
      ...(location.trim() !== (copy.locationHint ?? "")
        ? { locationHint: location.trim() || null }
        : {}),
      ...(hidden !== copy.hiddenFromProfile ? { hiddenFromProfile: hidden } : {}),
    };
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    patch.mutate(body, {
      onSuccess: () => {
        toast({ title: t("copy.saved"), tone: "success" });
        onClose();
        // FR-NOTIF-02: offer push after a listing.
        if (body.visibility && body.visibility !== "private") requestPushPrompt();
      },
      onError: (error) => {
        if (isApiError(error, "CONDITION_REQUIRED")) setErrors({ condition: error.message });
        else if (isApiError(error, "PRICE_REQUIRED"))
          setErrors({ askingPriceCents: error.message });
        else if (isApiError(error)) setErrors({ ...error.fieldErrors(), form: error.message });
      },
    });
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent title={t("copy.editTitle")}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t("copy.visibilityLabel")} description={t("copy.visibilityHelp")}>
            {(control) => (
              <Select
                {...control}
                value={visibility}
                onValueChange={(value) => setVisibility(value as CopyVisibility)}
                options={COPY_VISIBILITY.map((value) => ({ value, label: visibilityLabel(value) }))}
              />
            )}
          </Field>
          <Field label={t("copy.conditionLabel")} error={errors.condition ?? null}>
            {(control) => (
              <Select
                {...control}
                value={condition}
                onValueChange={(value) =>
                  setCondition(value as CopyCondition | typeof NO_CONDITION)
                }
                options={[
                  { value: NO_CONDITION, label: t("copy.conditionNone") },
                  ...COPY_CONDITION.map((value) => ({ value, label: conditionLabel(value) })),
                ]}
              />
            )}
          </Field>
          <Field
            label={t("copy.priceLabel")}
            description={t("copy.priceHelp")}
            error={errors.askingPriceCents ?? null}
          >
            {(control) => (
              <Input
                {...control}
                kind="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("copy.notesLabel")} error={errors.sellerNotes ?? null}>
            {(control) => (
              <Textarea
                {...control}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={t("copy.locationLabel")}
            description={t("copy.locationHelp")}
            error={errors.locationHint ?? null}
          >
            {(control) => (
              <Input
                {...control}
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            )}
          </Field>
          <Switch label={t("copy.hideFromProfile")} checked={hidden} onCheckedChange={setHidden} />
          {errors.form ? (
            <p role="alert" className="text-danger">
              {errors.form}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("copy.cancel")}
            </Button>
            <Button type="submit" loading={patch.isPending} loadingText={t("common.saving")}>
              {t("copy.save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveCopyDialog({ copy, onClose }: { copy: Copy; onClose: () => void }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const remove = useRemoveCopy(copy.id);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={t("copy.removeTitle")}
        description={t("copy.removeBody", { title: copy.work.title })}
      >
        {remove.error ? (
          <p role="alert" className="text-danger">
            {isApiError(remove.error) ? remove.error.message : t("errors.INTERNAL")}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            {t("copy.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  toast({ title: t("copy.removed"), tone: "success" });
                  navigate("/library");
                },
              })
            }
          >
            {t("copy.removeConfirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card as="section" className="flex flex-col gap-2 p-4">
      <h2 className="font-display text-lg">{title}</h2>
      {children}
    </Card>
  );
}

/** FR-DEM-01: counts only, never who (FR-DEM-04). */
function DemandPanel({ copyId }: { copyId: string }) {
  const demand = useCopyDemand(copyId);
  if (demand.isPending) return <Skeleton variant="text" lines={2} />;
  if (demand.isError) return <p className="text-ink-muted">{t("home.sectionError")}</p>;
  const d = demand.data;
  return (
    <>
      <DemandMeter level={d.level} wantedNearby={d.wantedNearby} />
      {d.level === "quiet" ? (
        <p className="text-ink-muted text-sm">{t("demand.quietBody")}</p>
      ) : null}
      <p className="text-ink-muted text-sm">
        {t("demand.signals", { views: d.views7d, saves: d.saves, offers: d.offersOpen })}
      </p>
      {d.wantedCanada > 0 ? (
        <p className="text-ink-muted text-sm">{t("demand.canada", { count: d.wantedCanada })}</p>
      ) : null}
    </>
  );
}

const openOffersSchema = z.array(offerSchema);

function OffersPanel({ offers, me }: { offers: unknown[]; me: string }) {
  const parsed = openOffersSchema.safeParse(offers);
  const items = parsed.success ? parsed.data : [];
  if (items.length === 0) return <p className="text-ink-muted">{t("copy.noOffers")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((offer) => (
        <OfferCard key={offer.id} offer={offer} me={me} link />
      ))}
    </ul>
  );
}

const loanHistorySchema = z.array(loanSchema);

/** FR-LOAN-01, FR-LOAN-05: lend an available copy, or return the active loan; the last 5 loans below. */
function LendingPanel({ copy, onLend }: { copy: CopyDetail; onLend: () => void }) {
  const parsed = loanHistorySchema.safeParse(copy.loanHistory);
  const history = parsed.success ? parsed.data : [];
  const active = history.find((loan) => loan.status === "active");
  const past = history.filter((loan) => loan.status === "returned");
  return (
    <div className="flex flex-col gap-3">
      {active ? (
        <ul>
          <LoanRow loan={active} />
        </ul>
      ) : copy.availability === "available" ? (
        <>
          <p className="text-ink-muted">{t("copy.notLent")}</p>
          <Button variant="secondary" icon={<BookUp className="size-4" />} onClick={onLend}>
            {t("loans.lend")}
          </Button>
        </>
      ) : (
        <p className="text-ink-muted">{t("loans.notLendable")}</p>
      )}
      {past.length > 0 ? (
        <>
          <h3 className="font-medium text-sm">{t("loans.historyHeading")}</h3>
          <ul>
            {past.map((loan) => (
              <LoanRow key={loan.id} loan={loan} />
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

export function CopyDetailPage() {
  const { copyId = "" } = useParams();
  const user = useOutletContext<Me>();
  const copy = useCopy(copyId);
  const [dialog, setDialog] = useState<"edit" | "remove" | "lend" | null>(null);
  usePageTitle(copy.data?.work.title ?? t("library.title"));

  const back = (
    <Link to="/library" className="mb-4 inline-block">
      {t("copy.backToLibrary")}
    </Link>
  );
  if (copy.isPending) {
    return (
      <div aria-busy="true" className="flex gap-6">
        <Skeleton variant="cover" className="w-44" />
        <Skeleton variant="text" lines={5} className="flex-1" />
      </div>
    );
  }
  if (copy.isError) {
    return (
      <>
        {back}
        {isApiError(copy.error, "NOT_FOUND") ? (
          <EmptyState
            headingLevel="h1"
            title={t("copy.notFoundHeading")}
            description={t("copy.notFoundBody")}
          />
        ) : (
          <ErrorState
            headingLevel="h1"
            title={t("errorBoundary.heading")}
            description={t("errorBoundary.body")}
            requestId={isApiError(copy.error) ? copy.error.requestId : null}
            onRetry={() => void copy.refetch()}
          />
        )}
      </>
    );
  }

  const data = copy.data;
  const { work, edition } = data;
  const reserved = data.availability === "reserved";
  return (
    <>
      <meta name="robots" content="noindex" />
      {back}
      <div className="flex flex-col gap-6 md:flex-row">
        <BookCover
          title={work.title}
          authors={work.authors}
          cover={edition?.cover ?? work.cover}
          size="lg"
          eager
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <PageHeader
            title={work.title}
            {...(work.authors.length ? { subtitle: byline(work.authors) } : {})}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={data.visibility === "private" ? "outline" : "primary"}>
              {visibilityLabel(data.visibility)}
            </Badge>
            <Badge tone={data.availability === "available" ? "success" : "warning"}>
              {t(`availability.${data.availability}`)}
            </Badge>
            {data.condition ? <ConditionBadge condition={data.condition} /> : null}
            <PriceTag visibility={data.visibility} askingPriceCents={data.askingPriceCents} />
          </div>
          <p className="flex items-center gap-1.5 text-ink">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">{t("copy.location")}: </span>
            {data.locationHint ?? t("copy.noLocation")}
          </p>
          {edition ? (
            <p className="text-ink-muted text-sm">
              {[edition.publisher, edition.publishDate].filter(Boolean).join(" · ")}
              {edition.isbn13 ? ` · ${t("book.isbn", { isbn: edition.isbn13 })}` : ""}
            </p>
          ) : null}
          {data.sellerNotes ? <p className="whitespace-pre-line">{data.sellerNotes}</p> : null}
          <p className="text-ink-muted text-sm">
            {t("copy.addedVia", {
              method: t(`copy.addedVia_${data.addedVia}`),
              date: formatDisplayDate(Date.parse(data.createdAt), Date.now()),
            })}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              icon={<Pencil className="size-4" />}
              variant="secondary"
              onClick={() => setDialog("edit")}
            >
              {t("copy.edit")}
            </Button>
            <Button
              icon={<Trash2 className="size-4" />}
              variant="ghost"
              disabled={reserved}
              onClick={() => setDialog("remove")}
            >
              {t("copy.remove")}
            </Button>
            <Link to={`/b/${work.id}/${work.slug}`} className="self-center">
              {t("book.description")}
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <Panel title={t("copy.demandHeading")}>
          <DemandPanel copyId={data.id} />
        </Panel>
        <Panel title={t("copy.offersHeading")}>
          <OffersPanel offers={data.openOffers} me={user.id} />
        </Panel>
        <Panel title={t("copy.lendingHeading")}>
          <LendingPanel copy={data} onLend={() => setDialog("lend")} />
        </Panel>
      </div>
      {dialog === "edit" ? <EditCopyDialog copy={data} onClose={() => setDialog(null)} /> : null}
      {dialog === "lend" ? <LendDialog copyId={data.id} onClose={() => setDialog(null)} /> : null}
      {dialog === "remove" ? (
        <RemoveCopyDialog copy={data} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}
