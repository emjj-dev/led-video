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
  const lastAdvanceAt = useRef(0);

  const [videos, setVideos] = useState<VideoItem[]>(initialVideos);
  const [index, setIndex] = useState(() => {
    const found = initialVideos.findIndex((v) => v.id === id);
    return found >= 0 ? found : 0;
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);

  indexRef.current = index;
  videosRef.current = videos;

  const current = videos[index] ?? null;

  const syncPlaylist = useCallback(async (preferredId?: string) => {
    const res = await fetch("/api/videos", { cache: "no-store" });
    if (!res.ok) throw new Error("Жагсаалт авахад алдаа гарлаа");
    const data = (await res.json()) as { videos: VideoItem[] };
    if (!data.videos.length) {
      setVideos([]);
      videosRef.current = [];
      setError("Бичлэг байхгүй");
      return [];
    }

    const prevId =
      preferredId ||
      videosRef.current[indexRef.current]?.id ||
      id ||
      data.videos[0]?.id;

    setVideos(data.videos);
    videosRef.current = data.videos;
    setError(null);

    const found = data.videos.findIndex((v) => v.id === prevId);
    const nextIndex = found >= 0 ? found : 0;
    indexRef.current = nextIndex;
    setIndex(nextIndex);
    return data.videos;
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        await syncPlaylist(id);
      } catch (err) {
        if (!cancelled) {
          if (initialVideos.length > 0) {
            setVideos(initialVideos);
            videosRef.current = initialVideos;
            const found = initialVideos.findIndex((v) => v.id === id);
            const start = found >= 0 ? found : 0;
            indexRef.current = start;
            setIndex(start);
          } else {
            setError(err instanceof Error ? err.message : "Алдаа гарлаа");
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [id, initialVideos, syncPlaylist]);

  // Quiet background refresh — only replace list when IDs change
  useEffect(() => {
    if (!kiosk) return;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const res = await fetch("/api/videos", { cache: "no-store" });
          if (!res.ok) return;
          const data = (await res.json()) as { videos: VideoItem[] };
          if (!data.videos.length) return;

          const prev = videosRef.current;
          const same =
            prev.length === data.videos.length &&
            prev.every((v, i) => v.id === data.videos[i]?.id);
          if (same) return;

          const currentId = prev[indexRef.current]?.id;
          setVideos(data.videos);
          videosRef.current = data.videos;
          const found = data.videos.findIndex((v) => v.id === currentId);
          const nextIndex = found >= 0 ? found : 0;
          indexRef.current = nextIndex;
          setIndex(nextIndex);
        } catch {
          // ignore
        }
      })();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [kiosk]);

  const playNext = useCallback(() => {
    const list = videosRef.current;
    if (list.length <= 1) {
      // single video: restart
      const el = videoRef.current;
      if (el) {
        el.currentTime = 0;
        void el.play().catch(() => setNeedsTap(true));
      }
      return;
    }
    if (advancingRef.current) return;
    const now = Date.now();
    if (now - lastAdvanceAt.current < 800) return;
    lastAdvanceAt.current = now;
    advancingRef.current = true;
    const next = (indexRef.current + 1) % list.length;
    indexRef.current = next;
    setIndex(next);
    window.setTimeout(() => {
      advancingRef.current = false;
    }, 900);
  }, []);

  const tryPlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    try {
      await el.play();
      setNeedsTap(false);
      setPlayError(null);
    } catch {
      setNeedsTap(true);
      if (!kiosk) {
        setPlayError("Play товч дарна уу");
      }
    }
  }, [kiosk]);

  // When current video changes, wait for media then play
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !current) return;

    advancingRef.current = false;
    setPlayError(null);

    const onReady = () => {
      void tryPlay();
    };

    el.addEventListener("loadeddata", onReady);
    el.addEventListener("canplay", onReady);

    // Ensure native autoplay attributes for WebView
    el.muted = true;
    el.defaultMuted = true;
    el.playsInline = true;

    void tryPlay();

    return () => {
      el.removeEventListener("loadeddata", onReady);
      el.removeEventListener("canplay", onReady);
    };
  }, [current?.id, tryPlay]);

  const onTimeUpdate = useCallback(() => {
    const el = videoRef.current;
    if (!el || advancingRef.current) return;
    const { duration, currentTime } = el;
    if (!Number.isFinite(duration) || duration < 1) return;
    // Only near the real end — avoid false advances at start on WebView
    if (currentTime > 1 && duration - currentTime <= 0.4) {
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
            key={current.id}
            ref={videoRef}
            className="player"
            src={current.url}
            autoPlay
            muted={muted}
            playsInline
            preload="auto"
            controls={!kiosk}
            controlsList="nodownload"
            onEnded={playNext}
            onTimeUpdate={onTimeUpdate}
            onPlaying={() => setNeedsTap(false)}
            onError={() => {
              setPlayError(`Видео алдаа: ${current.name}`);
              window.setTimeout(playNext, 1500);
            }}
          />

          {kiosk && needsTap && (
            <button
              type="button"
              className="kiosk-start"
              onClick={() => {
                void tryPlay();
              }}
            >
              Тоглуулах · Play
            </button>
          )}
        </div>

        {!kiosk && playError && <p className="play-banner">{playError}</p>}
      </section>
    </div>
  );
}
