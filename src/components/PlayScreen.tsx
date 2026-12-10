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
  const bootedRef = useRef(false);

  const startIndex = (() => {
    const found = initialVideos.findIndex((v) => v.id === id);
    return found >= 0 ? found : 0;
  })();

  const [videos, setVideos] = useState<VideoItem[]>(initialVideos);
  const [index, setIndex] = useState(startIndex);
  // If SSR already gave videos, show player immediately — don't block on refetch
  const [loading, setLoading] = useState(initialVideos.length === 0);
  const [error, setError] = useState<string | null>(
    initialVideos.length === 0 && !id ? "Бичлэг байхгүй" : null,
  );
  const [needsTap, setNeedsTap] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);

  indexRef.current = index;
  videosRef.current = videos;

  const current = videos[index] ?? null;

  const applyPlaylist = useCallback((list: VideoItem[], preferredId?: string) => {
    if (!list.length) {
      setVideos([]);
      videosRef.current = [];
      setError("Бичлэг байхгүй");
      return;
    }

    const keepId =
      preferredId ||
      videosRef.current[indexRef.current]?.id ||
      id ||
      list[0]?.id;

    setVideos(list);
    videosRef.current = list;
    setError(null);

    const found = list.findIndex((v) => v.id === keepId);
    const nextIndex = found >= 0 ? found : 0;
    indexRef.current = nextIndex;
    setIndex(nextIndex);
  }, [id]);

  // Boot once only — never re-run on array identity changes (that caused infinite loading)
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;

    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);

    async function boot() {
      try {
        const res = await fetch("/api/videos", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Жагсаалт авахад алдаа гарлаа");
        const data = (await res.json()) as { videos: VideoItem[] };
        if (cancelled) return;
        applyPlaylist(data.videos, id);
      } catch (err) {
        if (cancelled) return;
        // Keep SSR videos if fetch fails/times out
        if (videosRef.current.length === 0) {
          setError(
            err instanceof Error && err.name === "AbortError"
              ? "Сүлжээ удаан байна. Дахин ачаална уу."
              : err instanceof Error
                ? err.message
                : "Алдаа гарлаа",
          );
        }
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      }
    }

    void boot();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boot once on mount
  }, []);

  // Quiet background refresh for kiosk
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

          applyPlaylist(data.videos, prev[indexRef.current]?.id);
        } catch {
          // ignore
        }
      })();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [kiosk, applyPlaylist]);

  const playNext = useCallback(() => {
    const list = videosRef.current;
    if (list.length <= 1) {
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
      if (!kiosk) setPlayError("Play товч дарна уу");
    }
  }, [kiosk]);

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
    if (currentTime > 1 && duration - currentTime <= 0.4) {
      playNext();
    }
  }, [playNext]);

  if (loading && !current) {
    return (
      <div className={`video-shell is-display ${kiosk ? "is-kiosk" : ""}`}>
        <div className="empty-player">
          <p>Ачаалж байна…</p>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: "1rem" }}
            onClick={() => window.location.reload()}
          >
            Дахин ачаалах
          </button>
        </div>
      </div>
    );
  }

  if (error || !current) {
    return (
      <div className={`video-shell ${kiosk ? "is-display is-kiosk" : ""}`}>
        <div className="empty-player">
          <p>{error || "Бичлэг олдсонгүй"}</p>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: "1rem" }}
            onClick={() => window.location.reload()}
          >
            Дахин ачаалах
          </button>
          {!kiosk && (
            <Link className="btn ghost" href="/" style={{ marginTop: "0.75rem" }}>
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
              {index + 1}/{videos.length} · {current.name}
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
