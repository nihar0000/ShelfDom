/** One report in a list (FR-ADMIN-02): reason, target, people and age. */
import { Link } from "react-router";
import { formatDisplayDate } from "../../../shared/dates.ts";
import type { ReportAdmin } from "../../../shared/schemas/admin.ts";
import { Badge } from "../../components/ui/badge.tsx";
import { t } from "../../i18n/t.ts";

export function personLabel(person: ReportAdmin["reporter"]): string {
  return person === null ? "–" : person.handle ? `@${person.handle}` : person.displayName;
}

export function ReportRow({ report }: { report: ReportAdmin }) {
  return (
    <li className="border-border border-b py-3">
      <Link
        to={`/admin/reports/${report.id}`}
        className="flex flex-col gap-1 text-ink no-underline"
      >
        <span className="flex flex-wrap items-center gap-2">
          <Badge>{t(`admin.target_${report.targetType}`)}</Badge>
          <span className="font-medium">{t(`report.reason_${report.reason}`)}</span>
        </span>
        <span className="text-ink-muted text-sm">
          {t("admin.reportLine", {
            reporter: personLabel(report.reporter),
            target: personLabel(report.targetUser),
            date: formatDisplayDate(Date.parse(report.createdAt), Date.now()),
          })}
        </span>
      </Link>
    </li>
  );
}
