/**
 * Drizzle client over the D1 binding (SPEC.md §3.2, §6.5): bound parameters
 * only; raw SQL goes through the `sql` tagged template.
 */
import { drizzle } from "drizzle-orm/d1";
import { schema } from "./schema.ts";

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof createDb>;
