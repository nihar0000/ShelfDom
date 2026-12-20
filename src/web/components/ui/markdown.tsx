/**
 * Renders the small Markdown subset used by the static pages and legal drafts
 * (`docs/legal/*.md`, `src/web/content/*.md`): `#`–`###` headings, paragraphs,
 * `-` and `1.` lists, `**bold**` and `[links](url)`. Text is never parsed as
 * HTML; internal links use the router.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^-\s+(.*)$/;
const NUMBERED = /^\d+\.\s+(.*)$/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    if (list) blocks.push({ kind: "list", ...list });
    paragraph = [];
    list = null;
  };
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (line === "") {
      flush();
    } else if (heading) {
      flush();
      blocks.push({
        kind: "heading",
        level: (heading[1]?.length ?? 1) as 1 | 2 | 3,
        text: heading[2] ?? "",
      });
    } else if (bullet || numbered) {
      const ordered = numbered !== null;
      const item = (bullet?.[1] ?? numbered?.[1] ?? "").trim();
      if (paragraph.length > 0 || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push(item);
    } else if (list && raw.startsWith("  ")) {
      // An indented line continues the previous list item.
      list.items[list.items.length - 1] += ` ${line}`;
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const [, bold, label, href] = match;
    if (bold !== undefined) {
      nodes.push(<strong key={index}>{bold}</strong>);
    } else if (label !== undefined && href !== undefined) {
      nodes.push(
        href.startsWith("/") ? (
          <Link key={index} to={href}>
            {label}
          </Link>
        ) : (
          <a key={index} href={href} rel="noopener noreferrer">
            {label}
          </a>
        ),
      );
    }
    last = index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const HEADING_CLASSES = {
  1: "font-display text-3xl text-ink md:text-4xl",
  2: "mt-6 font-display text-2xl text-ink",
  3: "mt-4 font-semibold text-ink text-lg",
} as const;

export function Markdown({ source }: { source: string }) {
  return (
    <div className="flex flex-col gap-3 text-ink leading-relaxed">
      {parseMarkdown(source).map((block, i) => {
        const key = `${block.kind}-${i}`;
        if (block.kind === "heading") {
          const Tag = `h${block.level}` as const;
          return (
            <Tag key={key} className={HEADING_CLASSES[block.level]}>
              {inline(block.text)}
            </Tag>
          );
        }
        if (block.kind === "paragraph") return <p key={key}>{inline(block.text)}</p>;
        const List = block.ordered ? "ol" : "ul";
        return (
          <List
            key={key}
            className={`flex flex-col gap-1 ps-6 ${block.ordered ? "list-decimal" : "list-disc"}`}
          >
            {block.items.map((item) => (
              <li key={item}>{inline(item)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
