#!/usr/bin/env node
// One-off copy of SuperLanding's data out of Supabase into the server's PostgreSQL + MEDIA_DIR.
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SECRET_KEY=sb_secret_… \
//   DATABASE_URL=postgres://app:pw@host:5432/app MEDIA_DIR=/data/media \
//   node scripts/migrate-from-supabase.mjs [--dry-run]
//
// 1. applies db/schema.sql to the target;
// 2. copies every table (PostgREST, paged, in foreign-key order) with ON CONFLICT DO NOTHING, so it can be re-run;
//    then moves identity sequences past the copied ids;
// 3. downloads every Storage object of the app's buckets to MEDIA_DIR/<bucket>/<path> (skips files already there
//    with the same size);
// 4. rewrites stored Supabase Storage URLs (…/storage/v1/object/public/… and …/render/image/public/…?…) to
//    /media/… in every text and jsonb column;
// 5. prints row counts (source vs target) and file counts.
// --dry-run only reads Supabase (and the target, if DATABASE_URL is set) and prints the counts.
//
// Supabase is only READ: GET requests, plus the POST …/object/list endpoint that lists a bucket.
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import postgres from "postgres";

const DRY = process.argv.includes("--dry-run");
const unknown = process.argv.slice(2).filter((a) => a !== "--dry-run");
if (unknown.length) fail(`Unknown argument: ${unknown.join(" ")}. Usage: node scripts/migrate-from-supabase.mjs [--dry-run]`);

const SUPABASE_URL = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_SECRET_KEY ?? "";
const DATABASE_URL = process.env.DATABASE_URL ?? "";
const MEDIA_DIR = process.env.MEDIA_DIR ?? "";
if (!SUPABASE_URL || !KEY) fail("Set SUPABASE_URL and SUPABASE_SECRET_KEY (the source).");
if (!DRY && (!DATABASE_URL || !MEDIA_DIR)) fail("Set DATABASE_URL and MEDIA_DIR (the target).");

// Foreign-key order: parents first. Primary key used to page through each table.
const TABLES = [
  ["leads", "id"],
  ["posts", "id"],
  ["projects", "id"],
  ["settings", "key"],
  ["events", "id"],
  ["pages", "id"],
  ["card_templates", "id"],
  ["card_designs", "id"],
  ["app_users", "id"],
  ["login_codes", "id"],
  ["invitations", "id"],
  ["invitation_wishes", "id"],
  ["invitation_members", "id"],
  ["guest_groups", "id"],
  ["guests", "id"],
  ["rsvps", "id"],
  ["shop_books", "id"],
  ["shop_members", "id"],
];
const BUCKETS = ["media"];
const PAGE = 1000;
const INSERT_CHUNK = 200;

// New-style keys (sb_secret_…) go in `apikey` only; legacy JWT keys also as a Bearer token.
const authHeaders = { apikey: KEY, ...(KEY.startsWith("eyJ") ? { Authorization: `Bearer ${KEY}` } : {}) };

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

async function sb(method, url, init = {}) {
  if (method !== "GET" && !(method === "POST" && url.includes("/storage/v1/object/list/"))) throw new Error(`refusing ${method} ${url}`);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, method, headers: { ...authHeaders, ...(init.headers ?? {}) } });
    if (res.ok || attempt >= 4 || (res.status < 500 && res.status !== 429)) return res;
    await new Promise((r) => setTimeout(r, 500 * attempt));
  }
}

const errText = async (res) => {
  const t = await res.text().catch(() => "");
  return `${res.status} ${t.slice(0, 300)}`;
};

// ───────────── tables ─────────────

/** Pages through a table; calls onPage(rows) for each page. Returns { total } or { missing: reason }. */
async function readTable(table, pk, onPage) {
  let offset = 0;
  let total = null;
  for (;;) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?select=*&order=${pk}.asc&limit=${PAGE}&offset=${offset}`;
    const res = await sb("GET", url, { headers: { Prefer: "count=exact" } });
    if (!res.ok) {
      const msg = await errText(res);
      if (offset === 0 && (res.status === 404 || /PGRST205|does not exist|Could not find the table/i.test(msg))) return { missing: msg };
      throw new Error(`${table}: ${msg}`);
    }
    const t = Number((res.headers.get("content-range") ?? "").split("/")[1]);
    if (Number.isFinite(t)) total = t;
    const rows = await res.json();
    if (rows.length) await onPage(rows);
    offset += rows.length;
    // Stop on an empty page, or once the exact count is reached (Supabase may cap pages below PAGE).
    if (!rows.length || (total != null ? offset >= total : rows.length < PAGE)) return { total: total ?? offset };
  }
}

async function targetColumns(sql, table) {
  const rows = await sql`
    select a.attname as name, format_type(a.atttypid, a.atttypmod) as type, t.typname as base, a.attidentity as identity
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
    where n.nspname = 'public' and c.relname = ${table} and a.attnum > 0 and not a.attisdropped`;
  return new Map(rows.map((r) => [r.name, r]));
}

const q = (name) => `"${name.replace(/"/g, '""')}"`;

async function insertRows(sql, table, columns, rows) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => columns.has(k));
  const dropped = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !columns.has(k));
  if (dropped.length) console.warn(`  ! ${table}: source columns not in db/schema.sql, skipped: ${dropped.join(", ")}`);
  const overriding = keys.some((k) => columns.get(k).identity === "a") ? " overriding system value" : "";
  let inserted = 0;
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const chunk = rows.slice(i, i + INSERT_CHUNK);
    const params = [];
    const values = chunk.map((r) => {
      const cells = keys.map((k) => {
        const col = columns.get(k);
        let v = r[k];
        if (v === undefined) return "default";
        // JSON goes over as text and is parsed by PostgreSQL, so a JSON string/array is never mistaken for text[]
        const json = col.base === "json" || col.base === "jsonb";
        params.push(json && v !== null ? JSON.stringify(v) : v);
        return `$${params.length}::${json ? "text::" : ""}${col.type}`;
      });
      return `(${cells.join(", ")})`;
    });
    const res = await sql.unsafe(`insert into ${q(table)} (${keys.map(q).join(", ")})${overriding} values ${values.join(", ")} on conflict do nothing`, params);
    inserted += res.count;
  }
  return inserted;
}

async function resetSequences(sql, table, columns) {
  for (const [name, col] of columns) {
    const seq = (await sql`select pg_get_serial_sequence(${table}, ${name}) as s`)[0].s;
    if (!seq || !col) continue;
    await sql.unsafe(`select setval('${seq.replace(/'/g, "''")}', coalesce((select max(${q(name)}) from ${q(table)}), 1), (select max(${q(name)}) from ${q(table)}) is not null)`);
  }
}

async function countTarget(sql, table) {
  try {
    return Number((await sql.unsafe(`select count(*)::int as n from ${q(table)}`))[0].n);
  } catch {
    return "-";
  }
}

// ───────────── storage ─────────────

async function* listBucket(bucket, prefix = "") {
  for (let offset = 0; ; ) {
    const res = await sb("POST", `${SUPABASE_URL}/storage/v1/object/list/${bucket}`, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit: PAGE, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!res.ok) throw new Error(`list ${bucket}/${prefix}: ${await errText(res)}`);
    const items = await res.json();
    for (const it of items) {
      const full = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id === null) yield* listBucket(bucket, full);
      else if (it.name !== ".emptyFolderPlaceholder") yield { path: full, size: Number(it.metadata?.size ?? -1) };
    }
    if (items.length < PAGE) return;
    offset += items.length;
  }
}

function safeTarget(bucket, key) {
  const parts = key.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p.includes("\\") || p.includes("\0"))) return null;
  const base = path.resolve(MEDIA_DIR, bucket);
  const file = path.join(base, ...parts);
  return file.startsWith(base + path.sep) ? file : null;
}

async function download(bucket, obj) {
  const file = safeTarget(bucket, obj.path);
  if (!file) return "bad";
  const have = await stat(file).catch(() => null);
  if (have?.isFile() && (obj.size < 0 || have.size === obj.size)) return "skipped";
  const url = `${SUPABASE_URL}/storage/v1/object/${bucket}/${obj.path.split("/").map(encodeURIComponent).join("/")}`;
  const res = await sb("GET", url);
  if (!res.ok || !res.body) throw new Error(`${bucket}/${obj.path}: ${await errText(res)}`);
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.part-${process.pid}`;
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
  return "downloaded";
}

// ───────────── URL rewrite ─────────────

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OBJECT_PUBLIC = `${SUPABASE_URL}/storage/v1/object/public/`;
const RENDER_PUBLIC = `${SUPABASE_URL}/storage/v1/render/image/public/`;
// …/render/image/public/<bucket>/<key>?width=…: the transform query (up to a quote, space, <, >, ) or backslash) is dropped.
const RENDER_RE = `${reEscape(RENDER_PUBLIC)}([^?"'\\s<>)\\\\]*)\\?[^"'\\s<>)\\\\]*`;

async function rewriteUrls(sql, table, columns) {
  let changed = 0;
  for (const [name, col] of columns) {
    const isJson = col.base === "json" || col.base === "jsonb";
    if (!isJson && !["text", "varchar", "bpchar"].includes(col.base)) continue;
    const c = q(name);
    const src = isJson ? `${c}::text` : c;
    const expr = `replace(replace(regexp_replace(${src}, $1, '/media/\\1', 'g'), $2, '/media/'), $3, '/media/')`;
    const res = await sql.unsafe(
      `update ${q(table)} set ${c} = ${isJson ? `(${expr})::${col.type}` : expr} where ${src} like $4`,
      [RENDER_RE, RENDER_PUBLIC, OBJECT_PUBLIC, `%${SUPABASE_URL.replace(/[\\%_]/g, "\\$&")}/storage/v1/%`],
    );
    if (res.count) console.log(`  ${table}.${name}: rewrote Storage URLs in ${res.count} row(s)`);
    changed += res.count;
  }
  return changed;
}

// ───────────── main ─────────────

async function main() {
  console.log(`${DRY ? "[dry-run] " : ""}Source: ${SUPABASE_URL}`);
  const sql = DATABASE_URL ? postgres(DATABASE_URL, { max: 4, onnotice: () => undefined }) : null;
  try {
    if (sql && !DRY) {
      const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
      await sql.unsafe(schema);
      console.log("Applied db/schema.sql");
    }

    const report = [];
    for (const [table, pk] of TABLES) {
      const columns = sql ? await targetColumns(sql, table) : new Map();
      let inserted = 0;
      let withUrls = 0;
      const r = await readTable(table, pk, async (rows) => {
        withUrls += rows.filter((row) => JSON.stringify(row).includes(`${SUPABASE_URL}/storage/v1/`)).length;
        if (!DRY) inserted += await insertRows(sql, table, columns, rows);
      });
      if (r.missing) {
        console.warn(`  ! ${table}: not in Supabase (${r.missing.slice(0, 120)}), skipped`);
        report.push({ table, source: "-", target: sql ? await countTarget(sql, table) : "-", inserted: 0, urls: 0 });
        continue;
      }
      if (!DRY) {
        await resetSequences(sql, table, columns);
        await rewriteUrls(sql, table, columns);
      }
      report.push({ table, source: r.total, target: sql ? await countTarget(sql, table) : "-", inserted, urls: withUrls });
      console.log(`  ${table}: ${r.total} row(s) in Supabase${DRY ? "" : `, ${inserted} new`}`);
    }

    const files = [];
    for (const bucket of BUCKETS) {
      const f = { bucket, listed: 0, bytes: 0, downloaded: 0, skipped: 0, failed: 0 };
      try {
        for await (const obj of listBucket(bucket)) {
          f.listed++;
          f.bytes += Math.max(0, obj.size);
          if (DRY) continue;
          try {
            const r = await download(bucket, obj);
            if (r === "bad") {
              f.failed++;
              console.warn(`  ! ${bucket}/${obj.path}: unsafe path, skipped`);
            } else f[r]++;
          } catch (e) {
            f.failed++;
            console.warn(`  ! ${e.message}`);
          }
        }
      } catch (e) {
        console.warn(`  ! bucket ${bucket}: ${e.message}`);
      }
      files.push(f);
    }

    console.log(`\n${DRY ? "[dry-run] " : ""}Tables (source → target):`);
    console.table(report.map((r) => ({ table: r.table, supabase: r.source, target: r.target, ...(DRY ? {} : { inserted: r.inserted }), "rows with Storage URLs": r.urls })));
    console.log(`${DRY ? "[dry-run] " : ""}Files:`);
    console.table(files.map((f) => ({ bucket: f.bucket, objects: f.listed, MB: +(f.bytes / 1048576).toFixed(1), ...(DRY ? {} : { downloaded: f.downloaded, "already there": f.skipped, failed: f.failed }) })));
    const mismatch = report.filter((r) => typeof r.source === "number" && typeof r.target === "number" && r.target < r.source);
    if (!DRY && mismatch.length) console.warn(`Target has fewer rows than Supabase in: ${mismatch.map((r) => r.table).join(", ")}`);
    if (!DRY && (mismatch.length || files.some((f) => f.failed))) process.exitCode = 2;
  } finally {
    await sql?.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
