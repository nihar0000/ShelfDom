/**
 * A pre-rendered public content page (SPEC.md §2.1, §7.1): Markdown content
 * with this deployment's placeholders filled in. The first heading is the
 * page's H1 and its title "{H1} · Shelfdom" (A11Y-05).
 */
import { usePageTitle } from "../../hooks/use-page-title.ts";
import { fillPlaceholders } from "../../lib/site.ts";
import { Markdown, parseMarkdown } from "../ui/markdown.tsx";

export function StaticPage({ source }: { source: string }) {
  const content = fillPlaceholders(source);
  const first = parseMarkdown(content)[0];
  usePageTitle(first?.kind === "heading" ? first.text : "Shelfdom");
  return (
    <article className="mx-auto w-full max-w-[72ch] px-4 py-10 md:px-6">
      <Markdown source={content} />
    </article>
  );
}
