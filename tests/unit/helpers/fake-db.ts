/**
 * A tiny in-memory stand-in for the Supabase client, covering the query chains the server code uses:
 * select / insert / update / upsert / delete, eq / neq / in / gte / lt / not(in), order, limit,
 * maybeSingle / single, and { count: "exact", head: true }.
 */
type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

let seq = 0;

export function createFakeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) tables[k] = v.map((r) => ({ ...r }));
  const table = (name: string) => (tables[name] ??= []);

  function query(name: string) {
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row | Row[] | null = null;
    let countOnly = false;
    let returning = false;
    const filters: Filter[] = [];
    let orderBy: { col: string; asc: boolean } | null = null;
    let max: number | null = null;

    const run = () => {
      const rows = table(name);
      if (op === "insert" || op === "upsert") {
        const list = (Array.isArray(payload) ? payload : [payload!]).map((r) => ({
          id: `id-${++seq}`,
          created_at: new Date().toISOString(),
          ...r,
        }));
        rows.push(...list);
        return { data: list, count: list.length, error: null };
      }
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        hit.forEach((r) => Object.assign(r, payload));
        return { data: returning ? hit : null, count: hit.length, error: null };
      }
      if (op === "delete") {
        tables[name] = rows.filter((r) => !hit.includes(r));
        return { data: null, count: hit.length, error: null };
      }
      if (orderBy) {
        const { col, asc } = orderBy;
        hit = [...hit].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1));
      }
      if (max !== null) hit = hit.slice(0, max);
      return { data: countOnly ? null : hit, count: hit.length, error: null };
    };

    const builder = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (op === "select") countOnly = Boolean(opts?.head);
        else returning = true;
        return builder;
      },
      insert(p: Row | Row[]) {
        op = "insert";
        payload = p;
        return builder;
      },
      upsert(p: Row | Row[]) {
        op = "upsert";
        payload = p;
        return builder;
      },
      update(p: Row) {
        op = "update";
        payload = p;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, v: unknown) {
        filters.push((r) => r[col] === v);
        return builder;
      },
      neq(col: string, v: unknown) {
        filters.push((r) => r[col] !== v);
        return builder;
      },
      in(col: string, vs: unknown[]) {
        filters.push((r) => vs.includes(r[col]));
        return builder;
      },
      gte(col: string, v: string) {
        filters.push((r) => String(r[col]) >= v);
        return builder;
      },
      lt(col: string, v: string) {
        filters.push((r) => String(r[col]) < v);
        return builder;
      },
      not(col: string, opName: string, v: string) {
        if (opName === "in") {
          const list = v.replace(/^\(|\)$/g, "").split(",");
          filters.push((r) => !list.includes(String(r[col])));
        }
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderBy = { col, asc: opts?.ascending ?? true };
        return builder;
      },
      limit(n: number) {
        max = n;
        return builder;
      },
      async maybeSingle() {
        const r = run();
        const list = (r.data ?? []) as Row[];
        return { data: list[0] ?? null, error: null };
      },
      async single() {
        const r = run();
        const list = (r.data ?? []) as Row[];
        return list[0] ? { data: list[0], error: null } : { data: null, error: { message: "no rows" } };
      },
      then<T>(resolve: (v: ReturnType<typeof run>) => T, reject?: (e: unknown) => T) {
        try {
          return Promise.resolve(resolve(run()));
        } catch (e) {
          return reject ? Promise.resolve(reject(e)) : Promise.reject(e);
        }
      },
    };
    return builder;
  }

  return { tables, client: { from: (name: string) => query(name) } };
}
