import { describe, expect, it } from "vitest";
import {
  bytesToHex,
  decodeBase64Url,
  encodeBase32LowerNoPadding,
  encodeBase64Url,
  generateToken,
  randomBytes,
  sha256Hex,
  timingSafeEqual,
} from "../../src/worker/lib/crypto.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("§6.2 crypto helpers", () => {
  it("§6.2 encodes RFC 4648 base32 test vectors in lowercase without padding", () => {
    expect(encodeBase32LowerNoPadding(bytes(""))).toBe("");
    expect(encodeBase32LowerNoPadding(bytes("f"))).toBe("my");
    expect(encodeBase32LowerNoPadding(bytes("fo"))).toBe("mzxq");
    expect(encodeBase32LowerNoPadding(bytes("foo"))).toBe("mzxw6");
    expect(encodeBase32LowerNoPadding(bytes("foobar"))).toBe("mzxw6ytboi");
  });

  it("§6.2 session tokens are 160 random bits in 32 base32 characters", () => {
    const token = generateToken();
    expect(token).toMatch(/^[a-z2-7]{32}$/);
    expect(generateToken()).not.toBe(token);
    expect(randomBytes(20)).toHaveLength(20);
  });

  it("§6.2 hashes with SHA-256 as lowercase hex", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe("000fff");
  });

  it("§6.2 round-trips base64url and rejects invalid input", () => {
    const data = new Uint8Array([251, 255, 191, 0, 1]);
    const encoded = encodeBase64Url(data);
    expect(encoded).toBe("-_-_AAE");
    expect(decodeBase64Url(encoded)).toEqual(data);
    expect(decodeBase64Url("-_-_AAE=")).toEqual(data);
    expect(() => decodeBase64Url("not base64!")).toThrow(TypeError);
    expect(() => decodeBase64Url("A")).toThrow(TypeError);
  });

  it("§6.2 compares secrets in constant time", () => {
    expect(timingSafeEqual("secret", "secret")).toBe(true);
    expect(timingSafeEqual("secret", "secreT")).toBe(false);
    expect(timingSafeEqual("secret", "secrets")).toBe(false);
  });
});
