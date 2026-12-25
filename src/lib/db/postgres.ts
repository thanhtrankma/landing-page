import "server-only";
import postgres from "postgres";
import { unstable_cache } from "next/cache";
import { connection } from "next/server";
import type { CacheHint, Db, Filter, Query, Row } from "./types";

// PostgreSQL on the server (DATABASE_URL), tables from db/schema.sql. Server side only.
// Values are sent as untyped parameters, so PostgreSQL types each one from the column it is compared with or
// written to (jsonb, text[], uuid, timestamptz…). Rows come back shaped like the PostgREST JSON the app was
// written against: timestamps as ISO strings, bigint ids and counts as numbers.

type Sql = ReturnType<typeof postgres>;
const g = globalThis as typeof globalThis & { __pg?: Sql };

function client(): Sql {
  if (!g.__pg) {
    g.__pg = postgres(process.env.DATABASE_URL!, {
      max: Number(process.env.DATABASE_POOL_MAX) || 10,
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => undefined,
      types: {
        // timestamptz → ISO string (JSON-safe for the data cache, same as before)
        date: { to: 1184, from: [1082, 1114, 1184], serialize: (x: Date | string) => (x instanceof Date ? x : new Date(x)).toISOString(), parse: (x: string) => new Date(x).toISOString() },
        // bigint (events.id, count(*)) → number
        int8: { to: 20, from: [20], serialize: (x: number | string | bigint) => String(x), parse: (x: string) => Number(x) },
      },
    });
  }
  return g.__pg;
}

// Table and column names come from the code, never from visitors; still refuse anything that is not a plain name.
const ident = (name: string) => {
  const n = name.trim();
  if (!/^[a-z_][a-z0-9_]*$/i.test(n)) throw new Error(`Tên cột/bảng không hợp lệ: ${name}`);
  return `"${n}"`;
};
const cols = (columns?: string) => (!columns || columns.trim() === "*" ? "*" : columns.split(",").map(ident).join(", "));

class Params {
  list: unknown[] = [];
  add(v: unknown) {
    this.list.push(v === undefined ? null : v);
    return `$${this.list.length}`;
  }
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function cond(f: Filter, p: Params): string {
  const c = ident(f.col);
  switch (f.op) {
    case "eq": return `${c} = ${p.add(f.val)}`;
    case "neq": return `${c} <> ${p.add(f.val)}`;
    case "gt": return `${c} > ${p.add(f.val)}`;
    case "gte": return `${c} >= ${p.add(f.val)}`;
    case "lt": return `${c} < ${p.add(f.val)}`;
    case "lte": return `${c} <= ${p.add(f.val)}`;
    case "in": return `${c} = any(${p.add([...(f.val as unknown[])])})`;
    case "is": return f.val === null ? `${c} is null` : `${c} is ${f.val ? "true" : "false"}`;
    case "ilike": return `${c}::text ilike ${p.add(`%${likeEscape(String(f.val))}%`)}`;
  }
}

function where(q: Pick<Query, "filters" | "or">, p: Params): string {
  const parts = (q.filters ?? []).map((f) => cond(f, p));
  if (q.or?.length) parts.push(`(${q.or.map((f) => cond(f, p)).join(" or ")})`);
  return parts.length ? ` where ${parts.join(" and ")}` : "";
}

async function selectNow<T>(table: string, q: Query): Promise<{ rows: T[]; count: number }> {
  const sql = client();
  const p = new Params();
  const w = where(q, p);
  const order = q.order?.length ? ` order by ${q.order.map((o) => `${ident(o.col)} ${o.asc ? "asc" : "desc"}`).join(", ")}` : "";
  const limit = q.limit != null ? ` limit ${Math.max(0, Math.floor(q.limit))}` : "";
  const offset = q.offset ? ` offset ${Math.max(0, Math.floor(q.offset))}` : "";
  const t = ident(table);
  const res = await sql.unsafe(`select ${cols(q.columns)}, count(*) over() as "__total" from ${t}${w}${order}${limit}${offset}`, p.list as never[]);
  let count = res.length ? Number(res[0].__total) : 0;
  if (!res.length && q.offset) {
    const c = new Params();
    count = Number((await sql.unsafe(`select count(*) as n from ${t}${where(q, c)}`, c.list as never[]))[0].n);
  }
  const rows = res.map((r) => {
    const o: Row = { ...r };
    delete o.__total;
    return o;
  }) as T[];
  return { rows, count };
}

/** Rows with different key sets go in separate statements (each one's missing columns take their defaults). */
async function insertRows<T>(table: string, list: Row[], conflict?: string): Promise<T[]> {
  const sql = client();
  const groups = new Map<string, number[]>();
  list.forEach((r, i) => {
    const k = Object.keys(r).sort().join(",");
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const out: T[] = new Array(list.length);
  for (const idx of groups.values()) {
    const keys = Object.keys(list[idx[0]]);
    if (!keys.length) {
      for (const i of idx) out[i] = (await sql.unsafe(`insert into ${ident(table)} default values returning *`))[0] as T;
      continue;
    }
    const p = new Params();
    const values = idx.map((i) => `(${keys.map((k) => p.add(list[i][k])).join(", ")})`).join(", ");
    let text = `insert into ${ident(table)} (${keys.map(ident).join(", ")}) values ${values}`;
    if (conflict) {
      const set = keys.filter((k) => k !== conflict);
      text += ` on conflict (${ident(conflict)}) do update set ${(set.length ? set : [conflict]).map((k) => `${ident(k)} = excluded.${ident(k)}`).join(", ")}`;
    }
    const rows = await sql.unsafe(`${text} returning *`, p.list as never[]);
    rows.forEach((row, n) => (out[idx[n]] = row as T));
  }
  return out;
}

export const postgresDb: Db = {
  mode: "postgres",

  async select<T = Row>(table: string, q: Query = {}, cache?: CacheHint) {
    if (!cache) return selectNow<T>(table, q);
    // Public reads: rendered at request time (the build has no database), then kept in the data cache under
    // the same tags/revalidate as before, so refreshSite()/updateTag() still refresh them on demand.
    await connection();
    return unstable_cache(() => selectNow<T>(table, q), ["db", table, JSON.stringify(q)], { tags: cache.tags, revalidate: cache.revalidate ?? 3600 })();
  },

  insert<T = Row>(table: string, rows: Row | Row[]) {
    return insertRows<T>(table, Array.isArray(rows) ? rows : [rows]);
  },

  async update<T = Row>(table: string, filters: Filter[], patch: Row) {
    const keys = Object.keys(patch);
    if (!keys.length) return (await selectNow<T>(table, { filters })).rows;
    const p = new Params();
    const set = keys.map((k) => `${ident(k)} = ${p.add(patch[k])}`).join(", ");
    return (await client().unsafe(`update ${ident(table)} set ${set}${where({ filters }, p)} returning *`, p.list as never[])) as unknown as T[];
  },

  upsert<T = Row>(table: string, rows: Row | Row[], onConflict: string) {
    return insertRows<T>(table, Array.isArray(rows) ? rows : [rows], onConflict);
  },

  async remove(table: string, filters: Filter[]) {
    const p = new Params();
    const res = await client().unsafe(`delete from ${ident(table)}${where({ filters }, p)}`, p.list as never[]);
    return res.count;
  },
};

/** Used when DATABASE_URL is missing in production: every read/write fails with a clear message (and the build,
 * which has no database, still marks the public pages as request-time). */
export const missingDb: Db = {
  mode: "postgres",
  async select(_table: string, _q?: Query, cache?: CacheHint) {
    if (cache) await connection();
    throw new Error("DATABASE_URL chưa được cấu hình.");
  },
  insert: async () => { throw new Error("DATABASE_URL chưa được cấu hình."); },
  update: async () => { throw new Error("DATABASE_URL chưa được cấu hình."); },
  upsert: async () => { throw new Error("DATABASE_URL chưa được cấu hình."); },
  remove: async () => { throw new Error("DATABASE_URL chưa được cấu hình."); },
};
