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
  const videosRef = useRef<VideoItem[]>(initialVideos);
  const indexRef = useRef(0);
  const advancingRef = useRef(false);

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

  indexRef.current = index;
  videosRef.current = videos;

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

      setVideos(data.videos);
      videosRef.current = data.videos;
      setError(null);
      setIndex((prev) => {
        const next = data.videos[prev] ? prev : 0;
        indexRef.current = next;
        return next;
      });
    } catch {
      // keep playing current list
    }
  }, []);

  // Always refresh once on mount (SSR list can be stale / incomplete on kiosk)
  useEffect(() => {
    let cancelled = false;
    async function boot() {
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
        const start = found >= 0 ? found : 0;
        setVideos(data.videos);
        videosRef.current = data.videos;
        setIndex(start);
        indexRef.current = start;
        setError(null);
      } catch (err) {
        if (!cancelled && initialVideos.length === 0) {
          setError(err instanceof Error ? err.message : "Алдаа гарлаа");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [id, initialVideos.length]);

  useEffect(() => {
    if (!kiosk) return;
    const timer = window.setInterval(() => {
      void refreshPlaylist();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [kiosk, refreshPlaylist]);

  const current = videos[index] ?? null;

  const playNext = useCallback(() => {
    const list = videosRef.current;
    if (list.length === 0 || advancingRef.current) return;
    advancingRef.current = true;
    const next = (indexRef.current + 1) % list.length;
    indexRef.current = next;
    setIndex(next);
    // allow next advance after src swap settles
    window.setTimeout(() => {
      advancingRef.current = false;
    }, 1200);
  }, []);

  // Explicit load+play whenever the current item changes (Android WebView needs this)
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !current) return;

    advancingRef.current = false;
    setPlayError(null);

    el.muted = true;
    el.defaultMuted = true;
    el.setAttribute("muted", "");
    el.setAttribute("playsinline", "");
    el.setAttribute("webkit-playsinline", "");

    // cache-bust for Fully Kiosk aggressive caching
    const src = kiosk
      ? `${current.url}${current.url.includes("?") ? "&" : "?"}k=${encodeURIComponent(current.id)}`
      : current.url;

    el.src = src;
    el.load();

    const tryPlay = () => {
      el.muted = true;
      void el.play().catch(() => {
        if (!kiosk) {
          setPlayError(
            "Автомат тоглуулалт блоклогдсон. Video controls-оор Play дарна уу.",
          );
        }
      });
    };

    tryPlay();
    const t1 = window.setTimeout(tryPlay, 250);
    const t2 = window.setTimeout(tryPlay, 1000);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [current?.id, current?.url, kiosk]);

  const onTimeUpdate = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const { duration, currentTime } = el;
    if (!Number.isFinite(duration) || duration <= 0) return;
    // Fully Kiosk / Android often skips the ended event — advance near the end
    if (duration - currentTime <= 0.35) {
      playNext();
    }
  }, [playNext]);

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
          {kiosk && (
            <div className="kiosk-badge" aria-hidden>
              {index + 1}/{videos.length}
            </div>
          )}
          <video
            ref={videoRef}
            className="player"
            autoPlay
            muted
            playsInline
            preload="auto"
            controls={!kiosk}
            controlsList="nodownload"
            onEnded={playNext}
            onTimeUpdate={onTimeUpdate}
            onError={() => {
              setPlayError(`Видео алдаа: ${current.name}`);
              window.setTimeout(playNext, 1000);
            }}
          />
        </div>

        {!kiosk && playError && <p className="play-banner">{playError}</p>}
      </section>
    </div>
  );
}
