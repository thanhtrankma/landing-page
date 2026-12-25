import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

// Files uploaded from the admin, kept on the server's disk: MEDIA_DIR/<bucket>/<key>, served by
// app/media/[bucket]/[...path] at /media/<bucket>/<key>. Same bucket and key layout as the old Supabase Storage.
export const MEDIA_BUCKET = "media";
export const MEDIA_BUCKETS = [MEDIA_BUCKET] as const;

const root = () => path.resolve(env.mediaDir);

/** Absolute path of a stored file, or null when the bucket is unknown or the key tries to leave the bucket. */
export function mediaFile(bucket: string, key: string[] | string): string | null {
  if (!(MEDIA_BUCKETS as readonly string[]).includes(bucket)) return null;
  const parts = Array.isArray(key) ? key : key.split("/");
  if (!parts.length || parts.some((p) => !p || p === "." || p === ".." || /[\\/\0]/.test(p))) return null;
  const base = path.join(root(), bucket);
  const file = path.join(base, ...parts);
  return file.startsWith(base + path.sep) ? file : null;
}

export const mediaUrl = (bucket: string, key: string) => `/media/${bucket}/${key}`;

/** Writes a new file and returns its public (site-relative) URL. */
export async function saveMedia(bucket: string, key: string, bytes: Buffer): Promise<string> {
  const file = mediaFile(bucket, key);
  if (!file) throw new Error("Đường dẫn tệp không hợp lệ.");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
  return mediaUrl(bucket, key);
}
