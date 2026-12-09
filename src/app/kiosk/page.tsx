import { Suspense } from "react";
import PlayScreen from "@/components/PlayScreen";
import { listVideos } from "@/lib/videos";

async function KioskContent() {
  const videos = await listVideos();

  return (
    <PlayScreen
      id={videos[0]?.id ?? ""}
      muted
      kiosk
      initialVideos={videos}
    />
  );
}

export default function KioskPage() {
  return (
    <Suspense
      fallback={
        <div className="video-shell is-display is-kiosk">
          <div className="empty-player">
            <p>LED Video</p>
          </div>
        </div>
      }
    >
      <KioskContent />
    </Suspense>
  );
}
