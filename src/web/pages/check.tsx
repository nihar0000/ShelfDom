/**
 * `/check` "Do I own it?" (SPEC.md FR-OWN-01 to FR-OWN-03, J4): find a book by
 * search or barcode, then see whether it is on the member's shelf (with
 * location, status and number of copies) or add it. The wanted-list action
 * joins this card in M4 and "Buy new" in M5.
 */
import { CheckCircle2, CircleSlash } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { Work } from "../../shared/schemas/books.ts";
import { AddToShelfButton } from "../components/domain/add-to-shelf-button.tsx";
import { AffiliateLinksFor } from "../components/domain/affiliate-links.tsx";
import { BarcodeScanner } from "../components/domain/barcode-scanner.tsx";
import { BookCover } from "../components/domain/book-cover.tsx";
import { PageHeader } from "../components/layout/page-header.tsx";
import { Button } from "../components/ui/button.tsx";
import { Card } from "../components/ui/card.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { Tabs } from "../components/ui/tabs.tsx";
import { useOwnership } from "../hooks/use-library.ts";
import { usePageTitle } from "../hooks/use-page-title.ts";
import { t } from "../i18n/t.ts";
import { isApiError } from "../lib/api.ts";
import { byline } from "../lib/format.ts";
import { IsbnResult, SearchResults } from "./add.tsx";

function OwnershipCard({
  work,
  editionId,
  addedVia,
}: {
  work: Work;
  editionId?: string;
  addedVia: "barcode" | "search";
}) {
  const check = useOwnership({ workId: work.id });
  return (
    <Card as="section" aria-live="polite" className="flex gap-4 p-4" aria-busy={check.isPending}>
      <BookCover title={work.title} authors={work.authors} cover={work.cover} size="md" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="font-semibold text-lg">
          <Link to={`/b/${work.id}/${work.slug}`}>{work.title}</Link>
        </h2>
        {work.authors.length > 0 ? <p className="text-ink-muted">{byline(work.authors)}</p> : null}
        {check.isPending ? (
          <Skeleton variant="text" lines={2} />
        ) : check.isError ? (
          <p role="alert" className="text-danger">
            {isApiError(check.error) ? check.error.message : t("errors.INTERNAL")}
          </p>
        ) : check.data.owned ? (
          <>
            <p className="flex items-center gap-2 font-semibold text-success">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              {t("check.onShelf")}
            </p>
            <p>{t("check.onShelfCount", { count: check.data.copies.length })}</p>
            <ul className="flex flex-col gap-1">
              {check.data.copies.map((copy) => (
                <li key={copy.id}>
                  <Link to={`/library/${copy.id}`}>
                    {t("check.copyLine", {
                      location: copy.locationHint ?? t("copy.noLocation"),
                      status: t(`availability.${copy.availability}`),
                    })}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className="flex items-center gap-2 font-semibold text-ink">
              <CircleSlash className="size-5" aria-hidden="true" />
              {t("check.notOnShelf")}
            </p>
            <div>
              <AddToShelfButton
                work={work}
                addedVia={addedVia}
                label={t("check.addToShelf")}
                size="md"
                {...(editionId ? { editionId } : {})}
              />
            </div>
            {/* FR-AFF-01: "Buy new" when no copy is listed nearby. */}
            <AffiliateLinksFor workId={work.id} />
          </>
        )}
      </div>
    </Card>
  );
}

export function CheckPage() {
  usePageTitle(t("check.title"));
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Work | null>(null);
  const [isbn, setIsbn] = useState<string | null>(null);

  return (
    <>
      <meta name="robots" content="noindex" />
      <PageHeader title={t("check.title")} subtitle={t("check.subtitle")} />
      <Tabs
        label={t("check.title")}
        defaultValue="search"
        className="max-w-2xl"
        items={[
          {
            value: "search",
            label: t("add.tabSearch"),
            content: (
              <div className="flex flex-col gap-4 pt-4">
                {picked ? (
                  <>
                    <OwnershipCard work={picked} addedVia="search" />
                    <Button variant="link" className="self-start" onClick={() => setPicked(null)}>
                      {t("check.another")}
                    </Button>
                  </>
                ) : (
                  <>
                    <Field label={t("check.searchLabel")}>
                      {(control) => (
                        <Input
                          {...control}
                          kind="search"
                          maxLength={100}
                          value={q}
                          onChange={(e) => setQ(e.target.value)}
                        />
                      )}
                    </Field>
                    <SearchResults
                      q={q}
                      renderAction={(work) => (
                        <Button size="sm" variant="secondary" onClick={() => setPicked(work)}>
                          {t("check.check")}
                        </Button>
                      )}
                    />
                  </>
                )}
              </div>
            ),
          },
          {
            value: "barcode",
            label: t("add.tabBarcode"),
            content: (
              <div className="flex flex-col gap-6 pt-4">
                <BarcodeScanner onIsbn={setIsbn} />
                {isbn ? (
                  <IsbnResult
                    isbn13={isbn}
                    renderAction={() => null}
                    renderResult={(work, editionId) => (
                      <OwnershipCard work={work} editionId={editionId} addedVia="barcode" />
                    )}
                  />
                ) : null}
              </div>
            ),
          },
        ]}
      />
    </>
  );
}
