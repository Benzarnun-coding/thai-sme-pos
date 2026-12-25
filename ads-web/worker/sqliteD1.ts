// Tests only: a D1 stand-in over node:sqlite, enough for prepare().bind().all()/first()/run() and batch().
import { DatabaseSync } from 'node:sqlite';

export function sqliteD1(schema: string): { raw: DatabaseSync; d1: D1Database } {
  const raw = new DatabaseSync(':memory:');
  raw.exec(schema);
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => ({ results: raw.prepare(sql).all(...(args as any[])) }),
    first: async () => raw.prepare(sql).get(...(args as any[])) ?? null,
    run: async () => { const r = raw.prepare(sql).run(...(args as any[])); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  // batch: in order and all or nothing, like D1; each statement's rows (D1 returns { results } for every statement, [] for writes).
  const batch = async (list: { all: () => Promise<{ results: unknown[] }> }[]) => {
    const out: { results: unknown[] }[] = [];
    raw.exec('BEGIN');
    try { for (const s of list) out.push(await s.all()); raw.exec('COMMIT'); }
    catch (e) { raw.exec('ROLLBACK'); throw e; }
    return out;
  };
  return { raw, d1: { prepare: (sql: string) => stmt(sql), batch } as unknown as D1Database };
}
