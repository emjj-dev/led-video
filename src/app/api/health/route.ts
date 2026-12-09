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
      const message = error instanceof Error ? error.message : "MongoDB алдаа";
      mongoError = message.includes("SSL") || message.includes("tlsv1")
        ? `${message} | Atlas → Network Access → 0.0.0.0/0 Allow from Anywhere нэмнэ үү`
        : message;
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
        getBlobAccess() === "public"
          ? "Public store — put/upload access:'public' шиг шууд URL-ээр тоглоно."
          : "Private store. LED-д Public store үүсгээд BLOB_ACCESS=public тавь.",
    },
  });
}
