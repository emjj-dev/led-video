import {
  getNowPlaying,
  isNowPlayingFresh,
  setNowPlaying,
} from "@/lib/now-playing";

export async function GET() {
  const now = await getNowPlaying();
  if (!now) {
    return Response.json({ playing: null, live: false });
  }
  const live = isNowPlayingFresh(now.updatedAt);
  return Response.json({
    playing: live ? now : null,
    live,
    last: now,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    videoId?: string;
    name?: string;
    index?: number;
    total?: number;
  } | null;

  if (!body?.videoId) {
    return Response.json({ error: "videoId шаардлагатай" }, { status: 400 });
  }

  const playing = await setNowPlaying({
    videoId: body.videoId,
    name: body.name || "",
    index: typeof body.index === "number" ? body.index : 0,
    total: typeof body.total === "number" ? body.total : 0,
  });

  return Response.json({ ok: true, playing });
}
