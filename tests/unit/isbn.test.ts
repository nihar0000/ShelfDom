import { describe, expect, it } from "vitest";
import {
  cleanIsbn,
  isBookEan,
  isbn10To13,
  isbn13To10,
  isValidIsbn10,
  isValidIsbn13,
  toIsbn13,
} from "../../src/shared/isbn.ts";

describe("FR-CAT-07 ISBN validation", () => {
  it("FR-CAT-07 validates ISBN-13 checksums", () => {
    expect(isValidIsbn13("9780441172719")).toBe(true); // Dune
    expect(isValidIsbn13("9780441172710")).toBe(false);
    expect(isValidIsbn13("978044117271")).toBe(false);
    expect(isValidIsbn13("97804411727AB")).toBe(false);
  });

  it("FR-CAT-07 validates ISBN-10 checksums, including X", () => {
    expect(isValidIsbn10("0441172717")).toBe(true);
    expect(isValidIsbn10("080442957X")).toBe(true);
    expect(isValidIsbn10("0441172718")).toBe(false);
    expect(isValidIsbn10("X441172717")).toBe(false);
  });

  it("FR-CAT-07 converts ISBN-10 to ISBN-13 and back", () => {
    expect(isbn10To13("0441172717")).toBe("9780441172719");
    expect(isbn10To13("080442957X")).toBe("9780804429573");
    expect(isbn13To10("9780441172719")).toBe("0441172717");
    expect(isbn13To10("9780804429573")).toBe("080442957X");
    expect(isbn13To10("9791032305690")).toBeNull();
  });

  it("FR-CAT-07 normalizes any valid input to ISBN-13", () => {
    expect(cleanIsbn(" 0-8044-2957-x ")).toBe("080442957X");
    expect(toIsbn13("978-0-441-17271-9")).toBe("9780441172719");
    expect(toIsbn13("0 441 17271 7")).toBe("9780441172719");
    expect(toIsbn13("1234567890")).toBeNull();
    expect(toIsbn13("not an isbn")).toBeNull();
  });
});

describe("FR-BAR-02 book barcodes", () => {
  it("FR-BAR-02 accepts 978 and 979 EAN-13 codes with a valid checksum", () => {
    expect(isBookEan("9780441172719")).toBe(true);
    expect(isBookEan("9791032305690")).toBe(true);
  });

  it("E-3.2 rejects non-book barcodes and bad checksums", () => {
    expect(isBookEan("4006381333931")).toBe(false); // a valid EAN-13, but not a book
    expect(isBookEan("9780441172710")).toBe(false);
    expect(isBookEan("978044117271")).toBe(false);
  });
});
