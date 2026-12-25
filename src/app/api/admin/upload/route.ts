import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth";
import { MEDIA_BUCKET, saveMedia } from "@/lib/media";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };
const MAX = 5 * 1024 * 1024;

export async function POST(request: Request) {
  if (!isAdminRequest(request)) return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  const file = (await request.formData()).get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Không có tệp." }, { status: 400 });
  const ext = TYPES[file.type];
  if (!ext) return NextResponse.json({ error: "Chỉ hỗ trợ ảnh PNG, JPG, WebP, GIF, AVIF." }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "Ảnh tối đa 5MB." }, { status: 400 });

  const name = `${new Date().toISOString().slice(0, 7)}/${randomBytes(8).toString("hex")}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  // Stored on the server's disk (MEDIA_DIR/media/<YYYY-MM>/<random>.<ext>), served at /media/media/….
  try {
    return NextResponse.json({ url: await saveMedia(MEDIA_BUCKET, name, bytes) });
  } catch (e) {
    console.error("[upload] could not save:", (e as Error).message);
    return NextResponse.json({ error: "Không lưu được ảnh trên máy chủ." }, { status: 500 });
  }
}
