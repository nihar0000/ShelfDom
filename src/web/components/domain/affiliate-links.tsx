/**
 * `AffiliateLinks` (SPEC.md §5.6, FR-AFF-01 to 04): retailer links with the
 * commission disclosure beside them. Never used in conversations, offers or trades.
 */
import type { BookDetail } from "../../../shared/schemas/library.ts";
import { useBook } from "../../hooks/use-books.ts";
import { useConfig } from "../../hooks/use-session.ts";
import { t } from "../../i18n/t.ts";
import { buttonClasses } from "../ui/button.tsx";

export function AffiliateLinks({ links }: { links: NonNullable<BookDetail["affiliate"]> }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-semibold text-sm">{t("affiliate.heading")}</p>
      <ul className="flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={link.retailer}>
            <a
              href={link.href}
              rel="sponsored nofollow noopener"
              aria-label={t("affiliate.link", { retailer: link.label })}
              className={buttonClasses("secondary", "sm", "no-underline")}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-ink-muted text-sm">{t("affiliate.disclosure")}</p>
    </div>
  );
}

/** For pages without the book detail (`/check`, wanted entries): links only when enabled. */
export function AffiliateLinksFor({ workId }: { workId: string }) {
  const config = useConfig();
  const enabled = config.data?.affiliateEnabled === true;
  const book = useBook(workId, enabled);
  const links = book.data?.affiliate;
  return enabled && links && links.length > 0 ? <AffiliateLinks links={links} /> : null;
}
