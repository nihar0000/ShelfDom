import { describe, expect, it } from "vitest";
import {
  bestCandidate,
  classifyMatch,
  lcsLength,
  ratio,
  scoreCandidate,
  tokenSetRatio,
} from "../../src/shared/fuzzy.ts";
import {
  normAuthorLastName,
  normalizeForMatch,
  normTitle,
  slugify,
} from "../../src/shared/text.ts";

/** Title score of an extracted title against a candidate title (both normalized as in FR-CAT-04). */
const titleScore = (extracted: string, candidate: string) =>
  tokenSetRatio(normTitle(extracted), normTitle(candidate));

type Expectation = { exact: number } | { atLeast: number } | { below: number };

// §13.4 reference fixtures plus the §8.2 categories: subtitles, leading articles,
// diacritics, typical OCR errors and series numbers (≥ 30 pairs).
const FIXTURES: Array<[string, string, Expectation]> = [
  // §13.4 reference table
  ["the hobbit", "Hobbit, or There and Back Again", { exact: 100 }],
  ["dune", "Dune", { exact: 100 }],
  [
    "harry potter and the philosophers stone",
    "Harry Potter and the Philosopher's Stone",
    { exact: 100 },
  ],
  ["the nane of the wind", "The Name of the Wind", { atLeast: 88 }],
  ["sapiens", "Sapiens: A Brief History of Humankind", { exact: 100 }],
  ["anne of green gables", "Anne of Avonlea", { below: 70 }],
  // Subtitles
  ["Educated", "Educated: A Memoir", { exact: 100 }],
  ["Thinking, Fast and Slow", "Thinking Fast and Slow", { exact: 100 }],
  ["Quiet", "Quiet: The Power of Introverts in a World That Can't Stop Talking", { exact: 100 }],
  ["The Body", "The Body: A Guide for Occupants", { exact: 100 }],
  // Leading articles
  ["Handmaid's Tale", "The Handmaid's Tale", { exact: 100 }],
  ["A Fine Balance", "Fine Balance", { exact: 100 }],
  ["An Ember in the Ashes", "Ember in the Ashes", { exact: 100 }],
  ["THE GREAT GATSBY", "The Great Gatsby", { exact: 100 }],
  // Diacritics and punctuation
  ["Les Miserables", "Les Misérables", { exact: 100 }],
  ["Cien anos de soledad", "Cien años de soledad", { exact: 100 }],
  ["Ender’s Game", "Ender's Game", { exact: 100 }],
  ["Pride & Prejudice", "Pride and Prejudice", { exact: 100 }],
  ["Catch 22", "Catch-22", { exact: 100 }],
  // Typical OCR errors (one or two letters misread)
  ["The Rnad", "The Road", { atLeast: 70 }],
  ["Mlddlemarch", "Middlemarch", { atLeast: 88 }],
  ["Station Elevem", "Station Eleven", { atLeast: 88 }],
  ["The Blind Asassin", "The Blind Assassin", { atLeast: 88 }],
  ["Lif of Pi", "Life of Pi", { atLeast: 88 }],
  ["Briqht Lights Big City", "Bright Lights, Big City", { atLeast: 88 }],
  // Series numbers
  // A bare series number is nearly a subset, so the title alone scores high;
  // FR-CAT-05's AI-confidence gate is what keeps such reads out of "matched".
  ["Harry Potter 3", "Harry Potter and the Prisoner of Azkaban", { exact: 92 }],
  ["Dune Messiah", "Dune", { exact: 100 }],
  ["A Clash of Kings", "A Game of Thrones", { below: 70 }],
  // Different books that share words
  ["The Two Towers", "The Return of the King", { below: 70 }],
  ["Emma", "Emma in the Night", { exact: 100 }],
  ["Persuasion", "Pride and Prejudice", { below: 70 }],
  ["Beloved", "Belonging", { below: 88 }],
  ["Normal People", "Conversations with Friends", { below: 70 }],
];

describe("§13.4 tokenSetRatio fixtures (≥ 30 pairs)", () => {
  it("§8.2 has at least 30 fixture pairs", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(30);
  });

  it.each(FIXTURES)("§13.4 %s vs %s", (extracted, candidate, expectation) => {
    const score = titleScore(extracted, candidate);
    if ("exact" in expectation) expect(score).toBe(expectation.exact);
    else if ("atLeast" in expectation) expect(score).toBeGreaterThanOrEqual(expectation.atLeast);
    else expect(score).toBeLessThan(expectation.below);
  });
});

describe("§13.4 ratio and LCS", () => {
  it("§13.4 ratio is 100 for two empty strings and 0 for one empty", () => {
    expect(ratio("", "")).toBe(100);
    expect(ratio("abc", "")).toBe(0);
  });

  it("§13.4 LCS length is the longest common subsequence", () => {
    expect(lcsLength("name", "nane")).toBe(3);
    expect(lcsLength("abcde", "ace")).toBe(3);
    expect(lcsLength("", "abc")).toBe(0);
  });

  it("§13.4 tokenSetRatio is symmetric", () => {
    expect(tokenSetRatio("name of the wind", "nane of the wind")).toBe(
      tokenSetRatio("nane of the wind", "name of the wind"),
    );
  });
});

describe("§13.4 normalization rules", () => {
  it("§13.4 turns & into and", () => {
    expect(normalizeForMatch("Pride & Prejudice")).toBe("pride and prejudice");
  });

  it("§13.4 skips name suffixes when taking the last name", () => {
    expect(normAuthorLastName("Martin Luther King Jr.")).toBe("king");
    expect(normAuthorLastName("Martin Luther King, Jr.")).toBe("king");
    expect(normAuthorLastName("Kurt Vonnegut, Jr.")).toBe("vonnegut");
    expect(normAuthorLastName("John Smith III")).toBe("smith");
    expect(normAuthorLastName("Jane Doe PhD")).toBe("doe");
    expect(normAuthorLastName("King, Stephen")).toBe("king");
  });

  it("§13.4 removes parenthesised roles before taking the last name", () => {
    expect(normAuthorLastName("Paulo Coelho (Author)")).toBe("coelho");
    expect(normAuthorLastName("Alan R. Clarke (Translator)")).toBe("clarke");
    expect(normAuthorLastName("(Editor)")).toBe("");
  });

  it("§2.1 slugs are ASCII, lowercase and hyphenated", () => {
    expect(slugify("The Name of the Wind")).toBe("the-name-of-the-wind");
    expect(slugify("Cien años de soledad")).toBe("cien-anos-de-soledad");
    expect(slugify("!!!")).toBe("book");
    expect(slugify("a".repeat(80)).length).toBe(60);
  });
});

describe("FR-CAT-04 candidate scoring", () => {
  const dune = { title: "Dune", authors: ["Frank Herbert"], hasCover: false };

  it("FR-CAT-04 author last name match scores 100", () => {
    expect(scoreCandidate("Dune", "Frank Herbert", dune)).toEqual({
      titleScore: 100,
      authorScore: 100,
      score: 100,
    });
  });

  it("FR-CAT-04 a missing extracted author scores 50", () => {
    const score = scoreCandidate("Dune", null, dune);
    expect(score.authorScore).toBe(50);
    expect(score.score).toBe(88);
  });

  it("FR-CAT-04 a different author scores 0", () => {
    const score = scoreCandidate("Dune", "Brian Herbert-Smith", dune);
    expect(score.authorScore).toBe(0);
    expect(score.score).toBe(75);
  });

  it("FR-CAT-04 matches the last name against any candidate author", () => {
    const candidate = {
      title: "Good Omens",
      authors: ["Terry Pratchett", "Neil Gaiman"],
      hasCover: false,
    };
    expect(scoreCandidate("Good Omens", "Gaiman", candidate).authorScore).toBe(100);
  });

  it("FR-CAT-04 adds 5 for a cover, capped at 100", () => {
    expect(scoreCandidate("Dune", null, { ...dune, hasCover: true }).score).toBe(93);
    expect(scoreCandidate("Dune", "Herbert", { ...dune, hasCover: true }).score).toBe(100);
  });

  it("FR-CAT-04 ties go to the closest title, then the first candidate", () => {
    const candidates = [
      { title: "Dune Messiah", authors: ["Frank Herbert"], hasCover: false, key: "a" },
      { title: "Dune", authors: ["Frank Herbert"], hasCover: true, key: "b" },
      { title: "Dune", authors: ["Frank Herbert"], hasCover: true, key: "c" },
    ];
    expect(bestCandidate("Dune", "Frank Herbert", candidates)?.candidate.key).toBe("b");
    expect(bestCandidate("Dune", "Frank Herbert", [])).toBeNull();
  });

  it("FR-CAT-04 ties on closeness go to the more popular work (unknown is lowest)", () => {
    const candidates = [
      { title: "Dune", authors: ["Frank Herbert"], hasCover: true, popularity: null, key: "a" },
      { title: "Dune", authors: ["Frank Herbert"], hasCover: true, popularity: 10, key: "b" },
      { title: "Dune", authors: ["Frank Herbert"], hasCover: true, popularity: 900, key: "c" },
    ];
    expect(bestCandidate("Dune", "Frank Herbert", candidates)?.candidate.key).toBe("c");
  });

  it("FR-CAT-04 staging case: The Alchemist beats its graphic novel and study guides", () => {
    const candidates = [
      {
        title: "The Alchemist Graphic Novel",
        authors: ["Paulo Coelho"],
        hasCover: true,
        key: "gn",
      },
      { title: "Sparknotes The Alchemist", authors: ["Paulo Coelho"], hasCover: true, key: "sn" },
      { title: "The Alchemist", authors: ["Paulo Coelho (Author)"], hasCover: true, key: "real" },
    ];
    expect(bestCandidate("THE ALCHEMIST", "Paulo Coelho", candidates)?.candidate.key).toBe("real");
  });

  it("FR-CAT-04 staging case: a single book beats the boxed set containing its title", () => {
    const candidates = [
      {
        title: "Complete Courage to Be Disliked Duology Boxed Set",
        authors: ["Ichirō Kishimi", "Fumitake Koga"],
        hasCover: true,
        key: "box",
      },
      {
        title: "Courage to Be Disliked",
        authors: ["Ichiro Kishimi", "Fumitake Koga"],
        hasCover: true,
        key: "book",
      },
    ];
    const best = bestCandidate(
      "COURAGE TO BE DISLIKED",
      "Ichiro Kishimi and Fumitake Koga",
      candidates,
    );
    expect(best?.candidate.key).toBe("book");
  });
});

describe("FR-CAT-05 thresholds at the boundaries", () => {
  it.each([
    [88, 0.75, "matched"],
    [88, 0.74, "needs_review"],
    [87, 0.99, "needs_review"],
    [70, 0.99, "needs_review"],
    [69, 0.99, "unmatched"],
    [100, 1, "matched"],
    [0, 0, "unmatched"],
  ] as const)("FR-CAT-05 score %i, confidence %f → %s", (score, confidence, status) => {
    expect(classifyMatch(score, confidence)).toBe(status);
  });
});
