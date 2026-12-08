import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "../../src/worker/lib/app-error.ts";
import {
  decodeCursor,
  encodeCursor,
  paginationQuerySchema,
  toPage,
} from "../../src/worker/lib/pagination.ts";

describe("§4.6 cursor pagination", () => {
  it("§4.6 defaults limit to 20 and accepts 1 to 50", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: "50", cursor: "abc" })).toEqual({
      limit: 50,
      cursor: "abc",
    });
    expect(paginationQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: "2.5" }).success).toBe(false);
  });

  it("§6.4 rejects unknown query keys", () => {
    expect(paginationQuerySchema.safeParse({ limit: "5", extra: "1" }).success).toBe(false);
  });

  it("§4.6 round-trips opaque cursors through a schema", () => {
    const schema = z.object({ t: z.number(), id: z.string() });
    const cursor = encodeCursor({ t: 5, id: "cpy_1" });
    expect(cursor).not.toContain("{");
    expect(decodeCursor(schema, cursor)).toEqual({ t: 5, id: "cpy_1" });
  });

  it("§4.6 turns malformed cursors into VALIDATION_FAILED", () => {
    const schema = z.object({ t: z.number() });
    for (const bad of ["!!!", encodeCursor({ t: "x" }), encodeCursor("plain")]) {
      try {
        decodeCursor(schema, bad);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).code).toBe("VALIDATION_FAILED");
      }
    }
  });

  it("§3.8 builds pages from limit + 1 rows", () => {
    const rows = [1, 2, 3];
    const full = toPage(
      rows,
      2,
      (n) => ({ n }),
      (n) => ({ after: n }),
    );
    expect(full.items).toEqual([{ n: 1 }, { n: 2 }]);
    expect(full.nextCursor).toBe(encodeCursor({ after: 2 }));
    const last = toPage(
      rows,
      3,
      (n) => n,
      (n) => n,
    );
    expect(last).toEqual({ items: [1, 2, 3], nextCursor: null });
  });
});
