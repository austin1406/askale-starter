/** A tiny in-memory stand-in for the Supabase query builder: just the filters the report uses. */
type Row = Record<string, unknown>;

export function fakeDb(tables: Record<string, Row[]>, opts: { error?: string } = {}) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q),
        neq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] !== v)), q),
        gte: (c: string, v: string) => ((rows = rows.filter((r) => r[c] != null && String(r[c]) >= v)), q),
        lt: (c: string, v: string) => ((rows = rows.filter((r) => r[c] != null && String(r[c]) < v)), q),
        limit: () => q,
        then: (resolve: (v: { data: Row[] | null; error: { message: string } | null }) => unknown) =>
          resolve(opts.error ? { data: null, error: { message: opts.error } } : { data: rows, error: null }),
      };
      return q;
    },
  };
}
