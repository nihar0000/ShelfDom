import { describe, expect, it } from "vitest";
import {
  hasControlChars,
  normAuthorLastName,
  normalizeForMatch,
  normalizeInput,
  normKey,
  normTitle,
  stripZeroWidth,
} from "../../src/shared/text.ts";

describe("§2.6 input hygiene", () => {
  it("§2.6 trims and normalizes to NFC", () => {
    expect(normalizeInput("  Cafe\u0301 ")).toBe("Café");
    expect(normalizeInput("Café")).toHaveLength(4);
  });

  it("§2.6 rejects control characters, allowing newline only in multi-line fields", () => {
    expect(hasControlChars("plain text")).toBe(false);
    expect(hasControlChars("bell\u0007")).toBe(true);
    expect(hasControlChars("tab\there")).toBe(true);
    expect(hasControlChars("line\nbreak")).toBe(true);
    expect(hasControlChars("line\nbreak", { allowNewline: true })).toBe(false);
    expect(hasControlChars("carriage\r\nreturn", { allowNewline: true })).toBe(true);
    expect(hasControlChars("del\u007f")).toBe(true);
    expect(hasControlChars("sep\u2028")).toBe(true);
  });

  it("§6.4 removes zero-width and bidi characters from names", () => {
    expect(stripZeroWidth("ad\u200Bmin")).toBe("admin");
    expect(stripZeroWidth("\uFEFFbook\u200D\u202Eworm")).toBe("bookworm");
    expect(stripZeroWidth("soft\u00ADhyphen")).toBe("softhyphen");
  });
});

describe("FR-CAT-03 matching normalization", () => {
  it("FR-CAT-03 strips diacritics, lowercases and removes punctuation", () => {
    expect(normalizeForMatch("Les Misérables")).toBe("les miserables");
    expect(normalizeForMatch("Harry Potter: and the Philosopher’s Stone!")).toBe(
      "harry potter and the philosophers stone",
    );
    expect(normalizeForMatch("Twenty-One   Lessons")).toBe("twenty one lessons");
    expect(normalizeForMatch("ﬁnal ＦＵＬＬＷＩＤＴＨ")).toBe("final fullwidth");
  });

  it("FR-CAT-03 drops a leading article from titles only", () => {
    expect(normTitle("The Hobbit")).toBe("hobbit");
    expect(normTitle("A Game of Thrones")).toBe("game of thrones");
    expect(normTitle("An Astronaut's Guide")).toBe("astronauts guide");
    expect(normTitle("Theory of Everything")).toBe("theory of everything");
    expect(normTitle("A")).toBe("a");
  });

  it("FR-CAT-03 uses the author's last name in either name order", () => {
    expect(normAuthorLastName("Frank Herbert")).toBe("herbert");
    expect(normAuthorLastName("Herbert, Frank")).toBe("herbert");
    expect(normAuthorLastName("Gabriel García Márquez")).toBe("marquez");
    expect(normAuthorLastName("")).toBe("");
    expect(normAuthorLastName(null)).toBe("");
    expect(normAuthorLastName(undefined)).toBe("");
  });

  it("FR-CAT-03 builds norm_key with a trailing | when there is no author", () => {
    expect(normKey("Dune", "Frank Herbert")).toBe("dune|herbert");
    expect(normKey("The Odyssey", null)).toBe("odyssey|");
  });
});
