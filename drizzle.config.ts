/**
 * drizzle-kit configuration (SPEC.md §4.4). Migrations are the hand-written,
 * normative SQL in `migrations/`, applied by Wrangler; drizzle-kit never
 * generates them. `pnpm exec drizzle-kit export` prints the SQL Drizzle derives
 * from `schema.ts`, which helps when reviewing a schema-drift test failure.
 */
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/worker/db/schema.ts",
  out: "./migrations",
});
