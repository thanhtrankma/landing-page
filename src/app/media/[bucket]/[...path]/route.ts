import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { mediaFile } from "@/lib/media";

// Serves the files uploaded from the admin (MEDIA_DIR/<bucket>/<key>). Keys are random and never rewritten,
// so browsers and Caddy may keep them for a year.
const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
};

async function serve(params: Promise<{ bucket: string; path: string[] }>, withBody: boolean) {
  const { bucket, path: key } = await params;
  const file = mediaFile(bucket, key);
  const info = file ? await stat(file).catch(() => null) : null;
  if (!file || !info?.isFile()) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const headers = {
    "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": String(info.size),
    "Last-Modified": info.mtime.toUTCString(),
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  };
  if (!withBody) return new Response(null, { status: 200, headers });
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { status: 200, headers });
}

export function GET(_request: Request, ctx: RouteContext<"/media/[bucket]/[...path]">) {
  return serve(ctx.params, true);
}

export function HEAD(_request: Request, ctx: RouteContext<"/media/[bucket]/[...path]">) {
  return serve(ctx.params, false);
}
