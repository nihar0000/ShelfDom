/** SEO escaping (SPEC.md §8.1 unit scope "SEO escaping", §7.4). */
import { describe, expect, it } from "vitest";
import { escapeHtml, jsonLd, truncate } from "../../src/worker/seo/escape.ts";

describe("§7.4 SEO escaping", () => {
  it("escapeHtml escapes the five markup characters", () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;",
    );
  });

  it("jsonLd can't close its script tag and still parses to the same value", () => {
    const value = { name: "</script><script>alert(1)</script> & \u2028" };
    const out = jsonLd(value);
    expect(out).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(out)).toEqual(value);
  });

  it("truncate keeps short text and cuts long text on a word boundary", () => {
    expect(truncate("  short   text ", 155)).toBe("short text");
    expect(truncate("one two three four five", 12)).toBe("one two…");
  });
});
