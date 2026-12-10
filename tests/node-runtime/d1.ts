/**
 * Test double: a D1Database over Node's built-in SQLite (`node:sqlite`), so the
 * workerd integration suite can also run under Node for v8 coverage (SPEC.md
 * §8.1 thresholds). It mirrors D1's result shapes: `all()` returns row objects,
 * `raw()` returns arrays, `batch()` is one transaction, foreign keys are on.
 */
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";

type Params = SQLInputValue[];

function toSqlite(value: unknown): SQLInputValue {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value as SQLInputValue;
}

class NodeD1Statement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: Params = [],
  ) {}

  bind(...values: unknown[]): NodeD1Statement {
    return new NodeD1Statement(this.db, this.sql, values.map(toSqlite));
  }

  private statement(): StatementSync {
    return this.db.prepare(this.sql);
  }

  async all<T>(): Promise<D1Result<T>> {
    return this.allSync<T>();
  }

  allSync<T>(): D1Result<T> {
    const statement = this.statement();
    if (statement.columns().length > 0) {
      const results = statement.all(...this.params) as T[];
      return { results, success: true, meta: meta(0, 0) } as D1Result<T>;
    }
    const info = statement.run(...this.params);
    return {
      results: [],
      success: true,
      meta: meta(Number(info.changes), Number(info.lastInsertRowid)),
    } as D1Result<T>;
  }

  async run<T>(): Promise<D1Result<T>> {
    return this.allSync<T>();
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.statement().get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (column ? (row[column] ?? null) : row) as T;
  }

  async raw<T extends unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const statement = this.statement();
    statement.setReturnArrays(true);
    const rows = statement.all(...this.params) as unknown as T[];
    if (options?.columnNames) {
      return [statement.columns().map((column) => column.name) as unknown as T, ...rows];
    }
    return rows;
  }
}

function meta(changes: number, lastRowId: number) {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: changes,
    last_row_id: lastRowId,
    changed_db: changes > 0,
    changes,
  };
}

export function createNodeD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  return {
    prepare: (sql: string) => new NodeD1Statement(db, sql),
    async batch<T>(statements: NodeD1Statement[]): Promise<D1Result<T>[]> {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.allSync<T>());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
    withSession() {
      throw new Error("withSession is not supported by the Node D1 test double");
    },
    dump() {
      throw new Error("dump is not supported by the Node D1 test double");
    },
  } as unknown as D1Database;
}
