/**
 * SQL fragments shared by services. D1 allows at most 100 bound parameters
 * per statement, so long `IN` lists go in as one JSON array parameter.
 */
import { type Column, type SQL, sql } from "drizzle-orm";

/** `column IN (…values)` with any number of values, bound as a single parameter. */
export function inList(column: Column | SQL, values: readonly string[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}
