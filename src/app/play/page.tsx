import { Suspense } from "react";
import PlayScreen from "@/components/PlayScreen";
import { listVideos } from "@/lib/videos";

type PlayPageProps = PageProps<"/play">;

function flag(value: string | string[] | undefined, fallback = false) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw == null) return fallback;
  return raw === "1" || raw === "true";
}

async function PlayContent({ searchParams }: PlayPageProps) {
  const query = await searchParams;
  const videos = await listVideos();
  const requested = Array.isArray(query.v) ? query.v[0] : query.v;
  const startId =
    (requested && videos.some((v) => v.id === requested) && requested) ||
    videos[0]?.id ||
    "";

  return (
    <PlayScreen
      id={startId}
      muted={flag(query.muted, true)}
      initialVideos={videos}
    />
  );
}

export default function PlayPage(props: PlayPageProps) {
  return (
    <Suspense
      fallback={
        <div className="video-shell is-display">
          <div className="empty-player">
            <p>Ачаалж байна…</p>
          </div>
        </div>
      }
    >
      <PlayContent {...props} />
    </Suspense>
  );
}
