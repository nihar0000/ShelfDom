/**
 * Text handling shared by client and server.
 * - Input hygiene (SPEC.md §2.6, §6.4): trim, Unicode NFC, control characters,
 *   zero-width characters.
 * - Catalogue matching keys (FR-CAT-03).
 */

// C0 and C1 control characters, DEL, and Unicode line/paragraph separators.
// Tab is treated as a control character too; only "\n" may be allowed.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const CONTROL_CHARS = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const CONTROL_CHARS_WITH_NEWLINE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
// Zero-width space, non-joiner, joiner, word joiner, BOM, soft hyphen, and the
// bidirectional controls that can disguise a name.
const ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD]/g;

/** Trim and normalize to Unicode NFC. Applied to every incoming string. */
export function normalizeInput(value: string): string {
  return value.normalize("NFC").trim();
}

/**
 * True when the string contains a control character.
 * Multi-line fields pass `{ allowNewline: true }` so "\n" is accepted. A carriage
 * return is never accepted; clients send "\n" only.
 */
export function hasControlChars(value: string, options: { allowNewline?: boolean } = {}): boolean {
  return options.allowNewline ? CONTROL_CHARS.test(value) : CONTROL_CHARS_WITH_NEWLINE.test(value);
}

/** Remove zero-width and bidi-control characters (handles and display names). */
export function stripZeroWidth(value: string): string {
  return value.replace(ZERO_WIDTH, "");
}

const DIACRITICS = /\p{M}+/gu;
const APOSTROPHES = /['’ʼ`]/g;
const NON_ALPHANUMERIC = /[^\p{L}\p{N}]+/gu;
const LEADING_ARTICLE = /^(?:the|a|an) /;

/**
 * Matching normalization (FR-CAT-03): NFKD, strip diacritics, lowercase, remove
 * punctuation, collapse whitespace. Apostrophes are removed outright ("Ender's" ->
 * "enders"); other punctuation becomes a space ("Twenty-One" -> "twenty one").
 */
export function normalizeForMatch(value: string): string {
  return value
    .normalize("NFKD")
    .replace(DIACRITICS, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(APOSTROPHES, "")
    .replace(NON_ALPHANUMERIC, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Normalized title with a leading "the", "a" or "an" dropped (FR-CAT-03). */
export function normTitle(title: string): string {
  const normalized = normalizeForMatch(title);
  const withoutArticle = normalized.replace(LEADING_ARTICLE, "");
  // A title that is only an article ("A") keeps it rather than becoming empty.
  return withoutArticle.length > 0 ? withoutArticle : normalized;
}

/**
 * Normalized last name of an author. Accepts "Frank Herbert" and "Herbert, Frank".
 * Returns "" when there is no author.
 */
export function normAuthorLastName(author: string | null | undefined): string {
  if (!author) return "";
  // §13.4: drop roles such as "(Author)" or "(Translator)" first.
  author = author.replace(/\([^)]*\)/g, " ");
  // "King, Stephen" puts the last name first, but "Stephen King, Jr." doesn't.
  const [head = "", tail = ""] = author.split(",", 2);
  const tailIsSuffix = NAME_SUFFIXES.has(normalizeForMatch(tail));
  const raw = author.includes(",") && !tailIsSuffix ? head : author;
  const tokens = normalizeForMatch(raw)
    .split(" ")
    .filter((token) => token.length > 0 && !NAME_SUFFIXES.has(token));
  return tokens.at(-1) ?? "";
}

/** §13.4: suffixes skipped when taking an author's last name. */
const NAME_SUFFIXES: ReadonlySet<string> = new Set(["jr", "sr", "ii", "iii", "iv", "phd"]);

/** URL slug for book pages (`/b/:workId/:slug`): ASCII, lowercase, hyphens, ≤ 60 characters. */
export function slugify(value: string): string {
  const slug = normalizeForMatch(value)
    .replace(/[^a-z0-9 ]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug.length > 0 ? slug : "book";
}

/** `norm_key = normTitle + "|" + normAuthorLastName` (FR-CAT-03). */
export function normKey(title: string, author: string | null | undefined): string {
  return `${normTitle(title)}|${normAuthorLastName(author)}`;
}
