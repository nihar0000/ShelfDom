/**
 * Header search (SPEC.md §5.4, FR-OWN-02): opens the search results on `/add`,
 * where books already on the member's shelf carry an "On your shelf" badge.
 */
import { Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { BOOK_QUERY_MIN } from "../../../shared/schemas/books.ts";
import { t } from "../../i18n/t.ts";
import { Input } from "../ui/input.tsx";
import { VisuallyHidden } from "../ui/visually-hidden.tsx";

export function GlobalSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  return (
    <search className="relative mx-auto block max-w-md">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const query = q.trim();
          if (query.length >= BOOK_QUERY_MIN) navigate(`/add?${new URLSearchParams({ q: query })}`);
        }}
      >
        <label htmlFor="global-search">
          <VisuallyHidden>{t("search.label")}</VisuallyHidden>
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
        />
        <Input
          id="global-search"
          kind="search"
          maxLength={100}
          placeholder={t("search.placeholder")}
          value={q}
          onChange={(event) => setQ(event.target.value)}
          className="pl-9"
        />
      </form>
    </search>
  );
}
