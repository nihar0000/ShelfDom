/**
 * ISBN and book-barcode checks (SPEC.md FR-CAT-07, FR-BAR-02, E-3.2).
 * Shared by the barcode screen (client) and the ISBN lookup (server).
 */

/** Remove spaces and hyphens and uppercase a trailing "x". */
export function cleanIsbn(input: string): string {
  return input.replace(/[\s-]+/g, "").toUpperCase();
}

export function isValidIsbn13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(value[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(value[12]);
}

export function isValidIsbn10(value: string): boolean {
  if (!/^\d{9}[\dX]$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const char = value[i] ?? "";
    sum += (char === "X" ? 10 : Number(char)) * (10 - i);
  }
  return sum % 11 === 0;
}

function isbn13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** A valid ISBN-10 as its ISBN-13 (978 prefix); assumes `isValidIsbn10`. */
export function isbn10To13(isbn10: string): string {
  const first12 = `978${isbn10.slice(0, 9)}`;
  return first12 + isbn13CheckDigit(first12);
}

/** A valid 978-prefixed ISBN-13 as its ISBN-10; null for 979 (no ISBN-10 exists). */
export function isbn13To10(isbn13: string): string | null {
  if (!isbn13.startsWith("978")) return null;
  const first9 = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return first9 + (check === 10 ? "X" : String(check));
}

/** FR-CAT-07: any valid ISBN-10 or ISBN-13 as a normalized ISBN-13, else null. */
export function toIsbn13(input: string): string | null {
  const value = cleanIsbn(input);
  if (isValidIsbn13(value)) return value;
  if (isValidIsbn10(value)) return isbn10To13(value);
  return null;
}

/** FR-BAR-02: an EAN-13 that is a book ISBN (978/979 prefix, valid checksum). */
export function isBookEan(code: string): boolean {
  return /^97[89]\d{10}$/.test(code) && isValidIsbn13(code);
}
