/** Test double for `cloudflare:test` when the integration suite runs under Node. */

interface D1Migration {
  name: string;
  queries: string[];
}

export function createExecutionContext(): ExecutionContext & { pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext & { pending: Promise<unknown>[] };
}

export async function waitOnExecutionContext(ctx: ExecutionContext): Promise<void> {
  await Promise.allSettled((ctx as unknown as { pending: Promise<unknown>[] }).pending);
}

export async function applyD1Migrations(db: D1Database, migrations: D1Migration[]): Promise<void> {
  for (const migration of migrations) {
    for (const query of migration.queries) await db.exec(query);
  }
}
