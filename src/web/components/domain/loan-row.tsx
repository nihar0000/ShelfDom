/** `LoanRow` (SPEC.md §5.6): borrower, due date and **Overdue** as text plus icon (E-7.4). */
import { AlertTriangle } from "lucide-react";
import { Link } from "react-router";
import { formatDisplayDate } from "../../../shared/dates.ts";
import type { Loan } from "../../../shared/schemas/loans.ts";
import { useDeleteLoan, useReturnLoan } from "../../hooks/use-loans.ts";
import { t } from "../../i18n/t.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { useToast } from "../ui/toast.tsx";
import { BookCover } from "./book-cover.tsx";
import { partyName } from "./offer-card.tsx";

function borrowerLabel(loan: Loan): string {
  return loan.borrower.kind === "name" ? loan.borrower.name : partyName(loan.borrower.user);
}

export function OverdueBadge() {
  return (
    <Badge tone="danger" icon={<AlertTriangle className="size-3.5" aria-hidden="true" />}>
      {t("loans.overdue")}
    </Badge>
  );
}

export function LoanRow({ loan, now = Date.now() }: { loan: Loan; now?: number }) {
  const { toast } = useToast();
  const giveBack = useReturnLoan();
  const remove = useDeleteLoan();
  const { work } = loan.copy;
  const lender = loan.role === "lender";
  const date = (iso: string) => formatDisplayDate(Date.parse(iso), now);
  const title = lender ? (
    <Link to={`/library/${loan.copy.id}`}>{work.title}</Link>
  ) : (
    <Link to={`/b/${work.id}/${work.slug}`}>{work.title}</Link>
  );

  return (
    <li className="flex gap-4 border-border border-b py-4 last:border-b-0">
      <BookCover title={work.title} authors={work.authors} cover={work.cover} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{title}</p>
        <p className="text-ink-muted text-sm">
          {lender
            ? t("loans.lentTo", { name: borrowerLabel(loan) })
            : t("loans.lentBy", { name: partyName(loan.lender) })}
          {" · "}
          {t("loans.lentOn", { date: date(loan.lentAt) })}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {loan.returnedAt
            ? t("loans.returnedOn", { date: date(loan.returnedAt) })
            : loan.dueAt
              ? t("loans.due", { date: date(loan.dueAt) })
              : t("loans.noDue")}
          {loan.overdue ? <OverdueBadge /> : null}
        </p>
        {loan.note ? <p className="text-ink-muted text-sm">{loan.note}</p> : null}
        {lender ? (
          <div className="mt-1">
            {loan.status === "active" ? (
              <Button
                size="sm"
                variant="secondary"
                loading={giveBack.isPending}
                onClick={() =>
                  giveBack.mutate(loan.id, {
                    onSuccess: () => toast({ title: t("loans.returned"), tone: "success" }),
                    onError: (error) => toast({ title: error.message, tone: "error" }),
                  })
                }
              >
                {t("loans.markReturned")}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(loan.id, {
                    onSuccess: () => toast({ title: t("loans.deleted"), tone: "success" }),
                    onError: (error) => toast({ title: error.message, tone: "error" }),
                  })
                }
              >
                {t("loans.delete")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </li>
  );
}
