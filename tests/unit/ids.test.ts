import { describe, expect, it } from "vitest";
import { ID_PREFIXES, idPattern, idTimestamp, isId, newId, ulid } from "../../src/shared/ids.ts";

describe("§4.1 prefixed ULIDs", () => {
  it("§4.1 generates <prefix>_<26 Crockford characters>", () => {
    const id = newId("usr");
    expect(id).toMatch(/^usr_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(isId("usr", id)).toBe(true);
  });

  it("§4.1 IDs sort by creation time", () => {
    const earlier = newId("cpy", 1_700_000_000_000);
    const later = newId("cpy", 1_700_000_000_001);
    expect(earlier < later).toBe(true);
    expect(idTimestamp(earlier)).toBe(1_700_000_000_000);
    expect(idTimestamp(ulid(42))).toBe(42);
  });

  it("§4.1 IDs are unique across many generations", () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newId("msg", 1)));
    expect(ids.size).toBe(2000);
  });

  it("§6.4 rejects wrong prefixes, lowercase, ambiguous letters and lengths", () => {
    const body = ulid(1);
    expect(isId("usr", `cpy_${body}`)).toBe(false);
    expect(isId("usr", `usr_${body.toLowerCase().replace(/[0-9]/g, "a")}`)).toBe(false);
    expect(isId("usr", `usr_${"I".repeat(26)}`)).toBe(false);
    expect(isId("usr", `usr_${body}X`)).toBe(false);
    expect(isId("usr", 123)).toBe(false);
    expect(idPattern("req").source).toBe("^req_[0-9A-HJKMNP-TV-Z]{26}$");
  });

  it("§4.1 covers every prefix in the storage conventions plus request IDs", () => {
    expect(ID_PREFIXES).toEqual([
      "usr",
      "wrk",
      "edn",
      "cpy",
      "scn",
      "sci",
      "wnt",
      "cnv",
      "msg",
      "off",
      "trd",
      "rev",
      "lon",
      "ntf",
      "psh",
      "rpt",
      "wtl",
      "aud",
      "req",
    ]);
  });

  it("§4.1 refuses times outside the 48-bit range and malformed IDs", () => {
    expect(() => ulid(-1)).toThrow(RangeError);
    expect(() => ulid(2 ** 48)).toThrow(RangeError);
    expect(() => ulid(1.5)).toThrow(RangeError);
    expect(() => idTimestamp("usr_short")).toThrow(TypeError);
  });
});
