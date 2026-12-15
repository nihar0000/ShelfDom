/**
 * Catalogue matching (SPEC.md FR-CAT-04, FR-CAT-05, §13.4).
 * `tokenSetRatio` is equivalent to RapidFuzz `token_set_ratio`, built on an
 * LCS-based `ratio`. Inputs to `tokenSetRatio` are already normalized
 * (`normTitle`), so tokens are split on single spaces.
 */
import { normAuthorLastName, normTitle } from "./text.ts";

/** Length of the longest common subsequence of two strings (two-row DP). */
export function lcsLength(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  let previous = new Array<number>(b.length + 1).fill(0);
  let current = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      current[j] =
        a[i - 1] === b[j - 1]
          ? (previous[j - 1] ?? 0) + 1
          : Math.max(previous[j] ?? 0, current[j - 1] ?? 0);
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length] ?? 0;
}

/** `2 × LCS / (len(x) + len(y)) × 100`; 100 when both are empty (§13.4). Unrounded. */
export function ratio(x: string, y: string): number {
  if (x.length === 0 && y.length === 0) return 100;
  return ((2 * lcsLength(x, y)) / (x.length + y.length)) * 100;
}

function tokenSet(value: string): Set<string> {
  return new Set(value.split(" ").filter((token) => token.length > 0));
}

const join = (tokens: Iterable<string>) => [...tokens].sort().join(" ");

/** 0 to 100 (§13.4). */
export function tokenSetRatio(a: string, b: string): number {
  const setA = tokenSet(a);
  const setB = tokenSet(b);
  const inter = join([...setA].filter((token) => setB.has(token)));
  const diffA = join([...setA].filter((token) => !setB.has(token)));
  const diffB = join([...setB].filter((token) => !setA.has(token)));
  const s1 = inter;
  const s2 = `${inter} ${diffA}`.trim();
  const s3 = `${inter} ${diffB}`.trim();
  return Math.round(Math.max(ratio(s1, s2), ratio(s1, s3), ratio(s2, s3)));
}

export interface MatchCandidate {
  title: string;
  authors: readonly string[];
  hasCover: boolean;
  /** FR-CREST-01 popularity `p`, used only to break ties; null or absent when unknown. */
  popularity?: number | null;
}

export interface CandidateScore {
  titleScore: number;
  authorScore: 0 | 50 | 100;
  /** Integer 0 to 100, cover bonus included. */
  score: number;
}

export const COVER_BONUS = 5;

/** FR-CAT-04 scoring of one candidate against an extracted title and author. */
export function scoreCandidate(
  extractedTitle: string,
  extractedAuthor: string | null,
  candidate: MatchCandidate,
): CandidateScore {
  const titleScore = tokenSetRatio(normTitle(extractedTitle), normTitle(candidate.title));
  const lastName = normAuthorLastName(extractedAuthor);
  let authorScore: CandidateScore["authorScore"];
  if (lastName === "") authorScore = 50;
  else
    authorScore = candidate.authors.some((author) => normAuthorLastName(author) === lastName)
      ? 100
      : 0;
  const raw = 0.75 * titleScore + 0.25 * authorScore + (candidate.hasCover ? COVER_BONUS : 0);
  return { titleScore, authorScore, score: Math.min(100, Math.round(raw)) };
}

export type MatchStatus = "matched" | "needs_review" | "unmatched";

export const MATCH_SCORE_THRESHOLD = 88;
export const REVIEW_SCORE_THRESHOLD = 70;
export const MATCH_CONFIDENCE_THRESHOLD = 0.75;

/** FR-CAT-05 thresholds. */
export function classifyMatch(score: number, aiConfidence: number): MatchStatus {
  if (score >= MATCH_SCORE_THRESHOLD && aiConfidence >= MATCH_CONFIDENCE_THRESHOLD)
    return "matched";
  if (score >= REVIEW_SCORE_THRESHOLD) return "needs_review";
  return "unmatched";
}

export interface Scored<T extends MatchCandidate> {
  candidate: T;
  score: CandidateScore;
}

/**
 * FR-CAT-04 order: higher score, then the closer title (fewest extra words),
 * then higher popularity (unknown lowest). True only when `b` strictly beats
 * `a`, so the first candidate wins a full tie.
 */
export function outranks(
  extractedTitle: string,
  b: Scored<MatchCandidate>,
  a: Scored<MatchCandidate>,
): boolean {
  if (b.score.score !== a.score.score) return b.score.score > a.score.score;
  const title = normTitle(extractedTitle);
  const closeB = ratio(title, normTitle(b.candidate.title));
  const closeA = ratio(title, normTitle(a.candidate.title));
  if (closeB !== closeA) return closeB > closeA;
  return (b.candidate.popularity ?? -1) > (a.candidate.popularity ?? -1);
}

/** The best candidate in FR-CAT-04 order, or null when there are none. */
export function bestCandidate<T extends MatchCandidate>(
  extractedTitle: string,
  extractedAuthor: string | null,
  candidates: readonly T[],
): Scored<T> | null {
  let best: Scored<T> | null = null;
  for (const candidate of candidates) {
    const next = { candidate, score: scoreCandidate(extractedTitle, extractedAuthor, candidate) };
    if (!best || outranks(extractedTitle, next, best)) best = next;
  }
  return best;
}
