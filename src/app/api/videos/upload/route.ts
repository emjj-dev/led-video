import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: [
          "video/mp4",
          "video/webm",
          "video/ogg",
          "video/quicktime",
          "video/x-msvideo",
          "video/avi",
          "video/x-m4v",
          "application/octet-stream",
        ],
        maximumSizeInBytes: 500 * 1024 * 1024,
        // pathname already unique from client
        addRandomSuffix: false,
        allowOverwrite: false,
      }),
      onUploadCompleted: async () => {
        // Metadata is saved by the client via POST /api/videos
      },
    });

    return Response.json(jsonResponse);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Upload token алдаа" },
      { status: 400 },
    );
  }
}
