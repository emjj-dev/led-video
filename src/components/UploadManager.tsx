"use client";

import Link from "next/link";
import { upload } from "@vercel/blob/client";
import { useCallback, useEffect, useState, type DragEvent } from "react";
import { makeUploadPathname } from "@/lib/video-shared";
import type { VideoItem } from "@/lib/videos";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function playHref(id: string) {
  return `/play?v=${encodeURIComponent(id)}&muted=1`;
}

export default function UploadManager() {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadLabel, setUploadLabel] = useState("Ачаалж байна…");
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const [storage, setStorage] = useState<"local" | "mongodb+blob">("local");
  const [blobAccess, setBlobAccess] = useState<"public" | "private">("public");
  const [blobReady, setBlobReady] = useState(false);
  // Set after mount to avoid SSR/client text mismatch (React #418)
  const [kioskUrl, setKioskUrl] = useState("/tv");
  const [mounted, setMounted] = useState(false);
  const [nowPlaying, setNowPlaying] = useState<{
    videoId: string;
    name: string;
    index: number;
    total: number;
  } | null>(null);
  const [tvLive, setTvLive] = useState(false);

  // Fully Kiosk must use /tv (vanilla HTML — no React)
  const kioskPath = "/tv";

  useEffect(() => {
    setMounted(true);
    setKioskUrl(`${window.location.origin}${kioskPath}`);
  }, []);

  const loadVideos = useCallback(async () => {
    try {
      const res = await fetch("/api/videos", { cache: "no-store" });
      if (!res.ok) throw new Error("Жагсаалт авахад алдаа гарлаа");
      const data = (await res.json()) as {
        videos: VideoItem[];
        storage?: "local" | "mongodb+blob";
        blobAccess?: "public" | "private";
        blobReady?: boolean;
      };
      setVideos(data.videos);
      if (data.storage) setStorage(data.storage);
      if (data.blobAccess) setBlobAccess(data.blobAccess);
      if (typeof data.blobReady === "boolean") setBlobReady(data.blobReady);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Алдаа гарлаа");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNowPlaying = useCallback(async () => {
    try {
      const res = await fetch("/api/now-playing", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        live?: boolean;
        playing?: {
          videoId: string;
          name: string;
          index: number;
          total: number;
        } | null;
      };
      setTvLive(Boolean(data.live && data.playing));
      setNowPlaying(data.live && data.playing ? data.playing : null);
    } catch {
      // ignore polling errors
    }
  }, []);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  useEffect(() => {
    void loadNowPlaying();
    const id = window.setInterval(() => void loadNowPlaying(), 4000);
    return () => window.clearInterval(id);
  }, [loadNowPlaying]);

  async function uploadFile(rawFile: File) {
    if (
      !rawFile.type.startsWith("video/") &&
      !/\.(mp4|webm|mov|avi|ogg)$/i.test(rawFile.name)
    ) {
      setError("Зөвхөн видео файл оруулна уу");
      return;
    }

    setUploading(true);
    setProgress(0);
    setUploadLabel("Бэлдэж байна…");
    setError(null);

    try {
      // 1080p and below: skip ffmpeg. Only >1080p tries browser transcode.
      let file = rawFile;
      let transcodeWarning: string | undefined;

      const { probeVideoSize, needsTvTranscode, transcodeForTv } =
        await import("@/lib/transcode-tv");

      let width = 0;
      let height = 0;
      try {
        setUploadLabel("Шалгаж байна…");
        ({ width, height } = await probeVideoSize(rawFile, 4000));
      } catch {
        // Large files / moov-at-end often timeout — upload as-is
      }

      if (needsTvTranscode(width, height)) {
        try {
          setUploadLabel("1080p болгож байна…");
          setProgress(0);
          file = await transcodeForTv(rawFile, (pct) => setProgress(pct));
        } catch (err) {
          file = rawFile;
          transcodeWarning =
            err instanceof Error
              ? `1080p хөрвүүлэлт амжилтгүй (${err.message}) — эх файлыг upload хийлээ`
              : "1080p хөрвүүлэлт амжилтгүй — эх файлыг upload хийлээ";
        }
      }

      setUploadLabel("Ачаалж байна…");
      setProgress(0);

      if (storage === "mongodb+blob") {
        if (!blobReady) {
          throw new Error(
            "BLOB_READ_WRITE_TOKEN байхгүй. Vercel Blob-д 'Add a read-write token' чагталж Redeploy хийнэ үү.",
          );
        }

        // ASCII-only pathname — Cyrillic/spaces break Blob MPU (looks like CORS)
        const pathname = makeUploadPathname(file.name);
        const useMultipart = file.size > 4.5 * 1024 * 1024;

        const blob = await upload(pathname, file, {
          access: blobAccess,
          handleUploadUrl: "/api/videos/upload",
          multipart: useMultipart,
          contentType: file.type || "video/mp4",
          onUploadProgress: (event) => {
            setProgress(Math.round(event.percentage));
          },
        });

        const res = await fetch("/api/videos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: file.name,
            url: blob.url,
            size: file.size,
            pathname: blob.pathname,
          }),
        });

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(data.error || "MongoDB-д хадгалахад алдаа гарлаа");
        }

        const data = (await res.json()) as { videos: VideoItem[] };
        setVideos(data.videos);
        if (transcodeWarning) setError(transcodeWarning);
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/videos");
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const data = JSON.parse(xhr.responseText) as {
                videos: VideoItem[];
              };
              setVideos(data.videos);
              resolve();
            } catch {
              reject(new Error("Хариу уншихад алдаа гарлаа"));
            }
          } else {
            try {
              const data = JSON.parse(xhr.responseText) as { error?: string };
              reject(new Error(data.error || "Upload амжилтгүй"));
            } catch {
              reject(new Error("Upload амжилтгүй"));
            }
          }
        };
        xhr.onerror = () => reject(new Error("Сүлжээний алдаа"));
        const body = new FormData();
        body.append("video", file);
        xhr.send(body);
      });
      if (transcodeWarning) setError(transcodeWarning);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Upload амжилтгүй";
      if (/cors|access|private|public/i.test(message)) {
        setError(
          `${message} — Blob store Access (${blobAccess}) таарахгүй байж магадгүй. Public store + BLOB_ACCESS=public шалгана уу.`,
        );
      } else {
        setError(message);
      }
    } finally {
      setUploading(false);
      setProgress(0);
      setUploadLabel("Ачаалж байна…");
    }
  }

  async function removeVideo(id: string) {
    const res = await fetch(`/api/videos?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setError("Устгахад алдаа гарлаа");
      return;
    }
    setVideos((prev) => prev.filter((v) => v.id !== id));
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void uploadFile(file);
  }

  return (
    <div className="video-shell">
      <header className="topbar">
        <div>
          <p className="brand">LED Video</p>
          <p className="tagline">
            Play дарахад бүх бичлэг дарааллаараа loop явна
          </p>
        </div>
        <div className="top-actions">
          <Link
            className="btn primary"
            href={kioskPath}
            target="_blank"
            rel="noopener noreferrer"
          >
            Kiosk
          </Link>
        </div>
      </header>

      <section className="panel">
        <div className="kiosk-card">
          <p className="drop-title">Fully Kiosk линк</p>
          <p className="drop-hint">
            Fully Kiosk Start URL · өөрчлөгдөхгүй · бүх бичлэг loop
          </p>
          <code className="kiosk-link" suppressHydrationWarning>
            {mounted ? kioskUrl : "/kiosk"}
          </code>
          <p className="drop-hint">
            Tablet/TV энэ сайттай ижил сүлжээ/URL ашиглана.
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(kioskUrl);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                } catch {
                  setError("Clipboard хуулахад алдаа гарлаа");
                }
              }}
            >
              {copied ? "Хуулагдлаа" : "Линк хуулах"}
            </button>
            <Link
              className="btn ghost"
              href={kioskPath}
              target="_blank"
              rel="noopener noreferrer"
            >
              Нээх
            </Link>
          </div>
        </div>

        <div
          className={`dropzone ${dragOver ? "active" : ""} ${uploading ? "busy" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <p className="drop-title">Видео upload</p>
          <p className="drop-hint">
            Чирж оруулах эсвэл сонгох · mp4, webm, mov · 500MB хүртэл
            {mounted
              ? ` · ${
                  storage === "mongodb+blob"
                    ? `Cloud · Blob ${blobAccess}${blobReady ? "" : " · TOKEN ДУТУУ"}`
                    : "Local диск"
                }`
              : ""}
          </p>
          <p className="drop-hint">
            4K/том файл upload хийхэд автоматаар 1080p H.264 Main болгоно
          </p>
          {storage === "local" && (
            <p className="drop-hint">
              Local горим: бичлэгээ <code>public/videos</code> хавтсанд хийгээд
              deploy хийнэ (Blob limit тойрох түр шийдэл)
            </p>
          )}
          <label className="btn primary file-btn">
            {uploading ? `${uploadLabel} ${progress}%` : "Файл сонгох"}
            <input
              type="file"
              accept="video/*,.mp4,.webm,.mov,.avi,.ogg"
              disabled={uploading}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadFile(file);
                e.target.value = "";
              }}
            />
          </label>
          {uploading && (
            <div className="progress-track" aria-hidden>
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
          )}
        </div>

        {error && <p className="error">{error}</p>}

        <div className={`now-playing-card ${tvLive ? "live" : ""}`}>
          <p className="drop-title">TV дээр одоо</p>
          {tvLive && nowPlaying ? (
            <>
              <p className="now-playing-name">{nowPlaying.name}</p>
              <p className="drop-hint">
                {nowPlaying.index + 1}/{nowPlaying.total || videos.length} ·
                тоглож байна
              </p>
            </>
          ) : (
            <p className="drop-hint">
              TV/Kiosk идэвхгүй эсвэл статус ирээгүй байна
            </p>
          )}
        </div>

        <div className="list-head">
          <h2>Бичлэгүүд ({videos.length})</h2>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              void loadVideos();
              void loadNowPlaying();
            }}
          >
            Шинэчлэх
          </button>
        </div>

        {loading ? (
          <p className="muted">Уншиж байна…</p>
        ) : videos.length === 0 ? (
          <p className="muted">Одоогоор бичлэг алга.</p>
        ) : (
          <ul className="playlist">
            {videos.map((video, index) => (
              <li
                key={video.id}
                className={`playlist-row${
                  tvLive && nowPlaying?.videoId === video.id ? " active" : ""
                }`}
              >
                <div className="play-item static">
                  <span className="idx">{index + 1}</span>
                  <span className="meta">
                    <strong>{video.name}</strong>
                    <small>
                      {formatSize(video.size)}
                      {tvLive && nowPlaying?.videoId === video.id
                        ? " · одоо явж байна"
                        : ""}
                    </small>
                  </span>
                </div>
                <div className="row-actions">
                  <Link
                    className="btn primary"
                    href={playHref(video.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Play
                  </Link>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => void removeVideo(video.id)}
                    aria-label="Устгах"
                  >
                    Устгах
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
