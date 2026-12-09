import { promises as fs } from "fs";
import path from "path";
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_TYPES,
  UPLOAD_DIR,
  ensureUploadDir,
  extensionOf,
  listVideos,
  sanitizeFilename,
} from "@/lib/videos";

const MAX_BYTES = 500 * 1024 * 1024; // 500MB

export async function GET() {
  const videos = await listVideos();
  return Response.json({ videos });
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("video");

  if (!(file instanceof File)) {
    return Response.json({ error: "Видео файл олдсонгүй" }, { status: 400 });
  }

  if (file.size <= 0) {
    return Response.json({ error: "Хоосон файл" }, { status: 400 });
  }

  if (file.size > MAX_BYTES) {
    return Response.json(
      { error: "Файл хэт том (дээд хэмжээ 500MB)" },
      { status: 413 },
    );
  }

  const originalName = sanitizeFilename(file.name || "video.mp4");
  const ext = extensionOf(originalName);

  if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_TYPES.has(file.type)) {
    return Response.json(
      { error: "Зөвхөн mp4, webm, mov, avi, ogg зөвшөөрнө" },
      { status: 400 },
    );
  }

  await ensureUploadDir();

  const stamp = Date.now();
  const safeBase = path.basename(originalName, ext) || "video";
  const filename = `${stamp}-${safeBase}${ext || ".mp4"}`;
  const target = path.join(UPLOAD_DIR, filename);

  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(target, buffer);

  const videos = await listVideos();
  const uploaded = videos.find((v) => v.id === filename);

  return Response.json({ ok: true, video: uploaded, videos }, { status: 201 });
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return Response.json({ error: "id шаардлагатай" }, { status: 400 });
  }

  const safeName = path.basename(id);
  if (safeName !== id || !ALLOWED_EXTENSIONS.has(extensionOf(safeName))) {
    return Response.json({ error: "Буруу файл" }, { status: 400 });
  }

  try {
    await fs.unlink(path.join(UPLOAD_DIR, safeName));
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
}
