"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { VideoItem } from "@/lib/videos";

type PlayScreenProps = {
  id: string;
  muted?: boolean;
  kiosk?: boolean;
  initialVideos?: VideoItem[];
};

export default function PlayScreen({
  id,
  muted = true,
  kiosk = false,
  initialVideos = [],
}: PlayScreenProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videos, setVideos] = useState<VideoItem[]>(initialVideos);
  const [index, setIndex] = useState(() => {
    const found = initialVideos.findIndex((v) => v.id === id);
    return found >= 0 ? found : 0;
  });
  const [loading, setLoading] = useState(initialVideos.length === 0);
  const [error, setError] = useState<string | null>(
    initialVideos.length === 0 && !id ? "Бичлэг байхгүй" : null,
  );
  const [playError, setPlayError] = useState<string | null>(null);
  const [isMuted] = useState(muted);

  const refreshPlaylist = useCallback(async () => {
    try {
      const res = await fetch("/api/videos", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { videos: VideoItem[] };
      if (!data.videos.length) {
        setVideos([]);
        setError("Бичлэг байхгүй");
        return;
      }

      setVideos((prev) => {
        const same =
          prev.length === data.videos.length &&
          prev.every((v, i) => v.id === data.videos[i]?.id);
        return same ? prev : data.videos;
      });
      setError(null);
      setIndex((prev) => {
        if (data.videos[prev]) return prev;
        return 0;
      });
    } catch {
      // keep playing current list
    }
  }, []);

  useEffect(() => {
    if (initialVideos.length > 0) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/videos", { cache: "no-store" });
        if (!res.ok) throw new Error("Жагсаалт авахад алдаа гарлаа");
        const data = (await res.json()) as { videos: VideoItem[] };
        if (cancelled) return;

        if (!data.videos.length) {
          setError("Бичлэг байхгүй");
          setVideos([]);
          return;
        }

        const found = data.videos.findIndex((v) => v.id === id);
        setVideos(data.videos);
        setIndex(found >= 0 ? found : 0);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Алдаа гарлаа");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, initialVideos.length]);

  useEffect(() => {
    if (!kiosk) return;
    const timer = window.setInterval(() => {
      void refreshPlaylist();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [kiosk, refreshPlaylist]);

  const current = videos[index] ?? null;

  const tryPlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = isMuted;
    try {
      await el.play();
      setPlayError(null);
    } catch {
      setPlayError("Автомат тоглуулалт блоклогдсон. Video controls-оор Play дарна уу.");
    }
  }, [isMuted]);

  useEffect(() => {
    setPlayError(null);
  }, [current?.id]);

  const playNext = useCallback(() => {
    if (videos.length === 0) return;
    setIndex((prev) => (prev + 1) % videos.length);
  }, [videos.length]);

  if (loading) {
    return (
      <div className={`video-shell is-display ${kiosk ? "is-kiosk" : ""}`}>
        <div className="empty-player">
          <p>Ачаалж байна…</p>
        </div>
      </div>
    );
  }

  if (error || !current) {
    return (
      <div className={`video-shell ${kiosk ? "is-display is-kiosk" : ""}`}>
        <div className="empty-player">
          <p>{error || "Бичлэг олдсонгүй"}</p>
          {!kiosk && (
            <Link className="btn primary" href="/">
              Upload хуудас
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`video-shell is-display ${kiosk ? "is-kiosk" : ""}`}>
      {!kiosk && (
        <header className="topbar">
          <div>
            <p className="brand">LED Video</p>
            <p className="tagline">
              {index + 1}/{videos.length} · {current.name} · бүгд loop
            </p>
          </div>
          <div className="top-actions">
            <Link className="btn ghost" href="/">
              Upload
            </Link>
          </div>
        </header>
      )}

      <section className="stage play-stage">
        <div className="player-frame">
          <video
            key={current.id}
            ref={videoRef}
            className="player"
            src={current.url}
            autoPlay
            muted={isMuted}
            playsInline
            preload="auto"
            controls
            controlsList="nodownload"
            onLoadedData={() => {
              void tryPlay();
            }}
            onCanPlay={() => {
              void tryPlay();
            }}
            onEnded={playNext}
            onError={() => {
              window.setTimeout(playNext, 800);
              setPlayError(`Видео ачаалахад алдаа: ${current.url}`);
            }}
          />
        </div>

        {playError && <p className="play-banner">{playError}</p>}
      </section>
    </div>
  );
}
