/**
 * `CrestCard` (SPEC.md §5.6): tier, score bar, percentile, rarest finds and
 * **Share** (FR-CREST-03 to 08).
 */
import { Share2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import type { Crest } from "../../../shared/schemas/crest.ts";
import { t } from "../../i18n/t.ts";
import { drawShareCard, shareOrDownload } from "../../lib/share-card.ts";
import { Button } from "../ui/button.tsx";
import { Card } from "../ui/card.tsx";
import { useToast } from "../ui/toast.tsx";
import { BookCover } from "./book-cover.tsx";
import { CrestAvatar } from "./crest-avatar.tsx";

export interface CrestCardProps {
  crest: Crest & { score: number; tier: NonNullable<Crest["tier"]> };
  handle: string;
  crestSeed: number;
}

export function CrestCard({ crest, handle, crestSeed }: CrestCardProps) {
  const { toast } = useToast();
  const [sharing, setSharing] = useState(false);
  const tierName = t(`crest.tiers.${crest.tier}`);
  const next = crest.nextTier;
  const filled = next ? Math.min(1, crest.score / next.threshold) : 1;

  const share = async () => {
    setSharing(true);
    try {
      const blob = await drawShareCard({
        handle,
        crestSeed,
        tier: crest.tier,
        tierName,
        score: crest.score,
        nextThreshold: next?.threshold ?? null,
        rarestTitles: crest.rarestFinds.map((work) => work.title),
        rarestHeading: t("crest.cardRarest"),
        domain: window.location.host,
      });
      await shareOrDownload(
        blob,
        `shelfdom-crest-${handle}.png`,
        t("crest.cardAlt", { tier: tierName, handle }),
      );
      toast({ title: t("crest.shared"), tone: "success" });
    } catch {
      toast({ title: t("crest.shareFailed"), tone: "error" });
    } finally {
      setSharing(false);
    }
  };

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-start">
        <div
          className="rounded-sm border-4 p-2"
          style={{ borderColor: `var(--color-tier-${crest.tier})` }}
        >
          <CrestAvatar seed={crestSeed} className="size-24" />
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <p className="text-ink-muted text-sm">{t("crest.tierLabel")}</p>
          <p className="font-display text-4xl" style={{ color: `var(--color-tier-${crest.tier})` }}>
            {tierName}
          </p>
          {crest.percentile !== null ? (
            <p>{t("crest.percentile", { percent: crest.percentile })}</p>
          ) : null}
        </div>
        <Button icon={<Share2 className="size-4" />} loading={sharing} onClick={() => void share()}>
          {t("crest.share")}
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        <p className="flex justify-between text-sm">
          <span>
            {t("crest.scoreLabel")} <span className="tabular">{crest.score.toFixed(3)}</span>
          </span>
          <span className="text-ink-muted">
            {next
              ? t("crest.toNext", {
                  tier: t(`crest.tiers.${next.tier}`),
                  threshold: next.threshold.toFixed(2),
                })
              : t("crest.topTier")}
          </span>
        </p>
        <div aria-hidden="true" className="h-3 w-full bg-surface-2">
          <div
            className="h-full"
            style={{ width: `${filled * 100}%`, background: `var(--color-tier-${crest.tier})` }}
          />
        </div>
      </div>
      {crest.rarestFinds.length > 0 ? (
        <section aria-labelledby="rarest-heading" className="flex flex-col gap-3">
          <h2 id="rarest-heading" className="text-xl">
            {t("crest.rarestHeading")}
          </h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {crest.rarestFinds.map((work) => (
              <li key={work.id} className="flex items-center gap-3">
                <BookCover title={work.title} authors={work.authors} cover={work.cover} size="sm" />
                <Link to={`/b/${work.id}/${work.slug}`}>{work.title}</Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </Card>
  );
}
