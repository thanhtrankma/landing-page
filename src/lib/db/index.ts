import "server-only";
import { localDb } from "./local";
import { missingDb, postgresDb } from "./postgres";
import type { Db } from "./types";

/**
 * PostgreSQL when DATABASE_URL is set. Without it, development uses the local JSON store (./.data); production
 * refuses to run on anything else, so every database call fails loudly instead of writing to a file.
 */
export const db: Db = process.env.DATABASE_URL ? postgresDb : process.env.NODE_ENV === "production" ? missingDb : localDb;
if (db === missingDb && process.env.NEXT_PHASE !== "phase-production-build") console.error("[db] DATABASE_URL chưa được cấu hình: mọi thao tác dữ liệu sẽ báo lỗi.");
export type { Db, Filter, Query, Row, CacheHint } from "./types";
export { TABLES } from "./types";
