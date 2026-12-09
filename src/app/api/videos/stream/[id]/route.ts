import { get } from "@vercel/blob";
import { getBlobAccess } from "@/lib/blob-config";
import { getVideoById } from "@/lib/videos";

export async function GET(
  _request: Request,
  context: RouteContext<"/api/videos/stream/[id]">,
) {
  const { id } = await context.params;
  const video = await getVideoById(id);
  if (!video) {
    return new Response("Not found", { status: 404 });
  }

  // Public blobs can redirect straight to CDN
  if (getBlobAccess() === "public") {
    return Response.redirect(video.blobUrl, 302);
  }

  try {
    const result = await get(video.pathname || video.blobUrl, {
      access: "private",
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return new Response("Not found", { status: 404 });
    }

    return new Response(result.stream, {
      headers: {
        "Content-Type": result.blob.contentType || "video/mp4",
        "Cache-Control": "private, max-age=3600",
        ...(result.blob.size
          ? { "Content-Length": String(result.blob.size) }
          : {}),
      },
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Blob уншихад алдаа гарлаа",
      },
      { status: 500 },
    );
  }
}
