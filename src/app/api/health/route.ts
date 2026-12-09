import { getBlobAccess, hasBlobToken } from "@/lib/blob-config";
import { hasMongo } from "@/lib/mongodb";
import { listVideos } from "@/lib/videos";

export async function GET() {
  let mongoOk = false;
  let mongoError: string | null = null;
  let videoCount = 0;

  if (hasMongo()) {
    try {
      const videos = await listVideos();
      videoCount = videos.length;
      mongoOk = true;
    } catch (error) {
      mongoError = error instanceof Error ? error.message : "MongoDB алдаа";
    }
  }

  return Response.json({
    ok: hasMongo() && hasBlobToken() && mongoOk,
    mongo: {
      configured: hasMongo(),
      connected: mongoOk,
      error: mongoError,
      videoCount,
    },
    blob: {
      tokenConfigured: hasBlobToken(),
      access: getBlobAccess(),
      tip:
        getBlobAccess() === "private"
          ? "Private store OK. LED-д илүү сайн: Public store үүсгээд BLOB_ACCESS=public тавь."
          : "Public store — видео URL шууд тоглоно.",
    },
  });
}
