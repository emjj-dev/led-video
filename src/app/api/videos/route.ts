import { promises as fs } from "fs";
import path from "path";
import { getBlobAccess, hasBlobToken } from "@/lib/blob-config";
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_TYPES,
  UPLOAD_DIR,
  createVideo,
  deleteVideo,
  ensureUploadDir,
  extensionOf,
  listVideos,
  sanitizeFilename,
  usesCloudStorage,
} from "@/lib/videos";

const MAX_BYTES = 500 * 1024 * 1024;

export async function GET() {
  const videos = await listVideos();
  return Response.json({
    videos,
    storage: usesCloudStorage() ? "mongodb+blob" : "local",
    blobAccess: getBlobAccess(),
    blobReady: hasBlobToken(),
  });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";

  // Cloud path: client already uploaded to Vercel Blob — save metadata only
  if (contentType.includes("application/json")) {
    const body = (await request.json()) as {
      name?: string;
      url?: string;
      size?: number;
      pathname?: string;
    };

    if (!body.url || !body.pathname || !body.name) {
      return Response.json(
        { error: "name, url, pathname шаардлагатай" },
        { status: 400 },
      );
    }

    if (!usesCloudStorage()) {
      return Response.json(
        { error: "MONGODB_URI Vercel env-д тохируулна уу" },
        { status: 500 },
      );
    }

    const video = await createVideo({
      name: sanitizeFilename(body.name),
      url: body.url,
      size: Number(body.size) || 0,
      pathname: body.pathname,
    });
    const videos = await listVideos();
    return Response.json({ ok: true, video, videos }, { status: 201 });
  }

  // Local path: save file to disk (dev only)
  if (usesCloudStorage()) {
    return Response.json(
      {
        error:
          "Vercel дээр шууд FormData upload болохгүй. Client Blob upload ашиглана.",
      },
      { status: 400 },
    );
  }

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

  const ok = await deleteVideo(id);
  if (!ok) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return Response.json({ ok: true });
}
