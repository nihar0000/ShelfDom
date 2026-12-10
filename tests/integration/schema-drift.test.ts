/**
 * Schema drift (SPEC.md §4.4, §8.2): the hand-written SQL migrations, applied to
 * Miniflare D1, must match the Drizzle schema in `src/worker/db/schema.ts`
 * column for column, key for key and index for index.
 */

import { env } from "cloudflare:workers";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { schema } from "../../src/worker/db/schema.ts";

interface ColumnInfo {
  name: string;
  notnull: number;
  pk: number;
}
interface ForeignKeyInfo {
  table: string;
  from: string;
  to: string;
  on_delete: string;
}
interface IndexInfo {
  name: string;
  unique: number;
  origin: string;
}

const pragma = async <T>(sql: string): Promise<T[]> => (await env.DB.prepare(sql).all<T>()).results;

const tables = Object.values(schema).map((table) => getTableConfig(table as SQLiteTable));

describe("§4.4 migrations match the Drizzle schema", () => {
  it("§4.4 the same set of tables exists", async () => {
    const rows = await pragma<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' AND name NOT LIKE 'works_fts%'",
    );
    expect(rows.map((row) => row.name).sort()).toEqual(tables.map((table) => table.name).sort());
  });

  for (const table of tables) {
    it(`§4.4 ${table.name}: columns, keys and indexes`, async () => {
      const columns = await pragma<ColumnInfo>(`PRAGMA table_info(${table.name})`);
      const pkColumns =
        table.primaryKeys[0]?.columns.map((column) => column.name) ??
        table.columns.filter((column) => column.primary).map((column) => column.name);

      expect(
        columns
          .map((column) => ({ name: column.name, notNull: column.notnull === 1 || column.pk > 0 }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ).toEqual(
        table.columns
          .map((column) => ({
            name: column.name,
            notNull: column.notNull || pkColumns.includes(column.name),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      expect(
        columns
          .filter((column) => column.pk > 0)
          .sort((a, b) => a.pk - b.pk)
          .map((column) => column.name),
      ).toEqual(pkColumns);

      const foreignKeys = await pragma<ForeignKeyInfo>(`PRAGMA foreign_key_list(${table.name})`);
      expect(
        foreignKeys
          .map((fk) => `${fk.from}->${fk.table}.${fk.to}:${fk.on_delete.toLowerCase()}`)
          .sort(),
      ).toEqual(
        table.foreignKeys
          .map((fk) => {
            const ref = fk.reference();
            const target = getTableConfig(ref.foreignTable).name;
            return `${ref.columns[0]?.name}->${target}.${ref.foreignColumns[0]?.name}:${(fk.onDelete ?? "no action").toLowerCase()}`;
          })
          .sort(),
      );

      const indexes = (await pragma<IndexInfo>(`PRAGMA index_list(${table.name})`)).filter(
        (index) => index.origin === "c",
      );
      expect(indexes.map((index) => `${index.name}:${index.unique}`).sort()).toEqual(
        table.indexes.map((index) => `${index.config.name}:${index.config.unique ? 1 : 0}`).sort(),
      );

      const uniqueColumns = (await pragma<IndexInfo>(`PRAGMA index_list(${table.name})`)).filter(
        (index) => index.origin === "u",
      ).length;
      expect(uniqueColumns).toBe(
        table.columns.filter((column) => column.isUnique).length + table.uniqueConstraints.length,
      );
    });
  }
});
