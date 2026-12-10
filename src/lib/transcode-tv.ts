"use client";

import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

const CORE_BASE =
  "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";

let ffmpegSingleton: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegSingleton?.loaded) return ffmpegSingleton;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    await ffmpeg.load({
      coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(
        `${CORE_BASE}/ffmpeg-core.wasm`,
        "application/wasm",
      ),
    });
    ffmpegSingleton = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

export async function probeVideoSize(
  file: File,
): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () =>
        reject(new Error("Видео metadata уншигдсангүй"));
      video.src = url;
    });

    return {
      width: video.videoWidth || 0,
      height: video.videoHeight || 0,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** TV/Fully Kiosk: anything above 1080p (or unknown size) needs re-encode. */
export function needsTvTranscode(width: number, height: number) {
  if (!width || !height) return true;
  return width > 1920 || height > 1080;
}

function tvOutputName(originalName: string) {
  const base = originalName.replace(/\.[^.]+$/, "") || "video";
  const safe = base.replace(/[^\w.-]+/g, "_").slice(0, 80) || "video";
  return `${safe}_1080p.mp4`;
}

async function runTranscode(
  ffmpeg: FFmpeg,
  inputName: string,
  outputName: string,
  withAudio: boolean,
) {
  const args = [
    "-i",
    inputName,
    "-vf",
    "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2",
    "-c:v",
    "libx264",
    "-profile:v",
    "main",
    "-level",
    "4.0",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "ultrafast",
    "-crf",
    "23",
    "-movflags",
    "+faststart",
  ];

  if (withAudio) {
    args.push("-c:a", "aac", "-b:a", "128k", "-ac", "2");
  } else {
    args.push("-an");
  }

  args.push("-y", outputName);
  await ffmpeg.exec(args);
}

/**
 * Re-encode to 1080p H.264 Main @ L4.0 for Fully Kiosk / Android TV WebView.
 */
export async function transcodeForTv(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<File> {
  const ffmpeg = await getFFmpeg();

  const progressHandler = ({ progress }: { progress: number }) => {
    if (!Number.isFinite(progress)) return;
    onProgress?.(Math.round(Math.min(1, Math.max(0, progress)) * 100));
  };
  ffmpeg.on("progress", progressHandler);

  const ext = (file.name.match(/\.[^.]+$/)?.[0] || ".mp4").toLowerCase();
  const inputName = `input${ext === ".mp4" || ext === ".mov" || ext === ".webm" || ext === ".avi" || ext === ".ogg" ? ext : ".mp4"}`;
  const outputName = "output.mp4";

  try {
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    try {
      await runTranscode(ffmpeg, inputName, outputName, true);
    } catch {
      // Silent / no-audio sources fail with AAC — retry video-only
      await runTranscode(ffmpeg, inputName, outputName, false);
    }

    const data = await ffmpeg.readFile(outputName);
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : new Uint8Array(data);

    return new File([bytes], tvOutputName(file.name), {
      type: "video/mp4",
      lastModified: Date.now(),
    });
  } finally {
    ffmpeg.off("progress", progressHandler);
    try {
      await ffmpeg.deleteFile(inputName);
    } catch {
      /* ignore */
    }
    try {
      await ffmpeg.deleteFile(outputName);
    } catch {
      /* ignore */
    }
  }
}

/**
 * If the file is too large for TV, transcode to 1080p; otherwise return as-is.
 */
export async function prepareVideoForTv(
  file: File,
  onStatus?: (status: "probe" | "transcode" | "skip", pct?: number) => void,
): Promise<{ file: File; transcoded: boolean }> {
  onStatus?.("probe");
  let width = 0;
  let height = 0;
  try {
    ({ width, height } = await probeVideoSize(file));
  } catch {
    // Unknown — still try to transcode for safety on TV uploads
  }

  if (!needsTvTranscode(width, height)) {
    onStatus?.("skip");
    return { file, transcoded: false };
  }

  onStatus?.("transcode", 0);
  const out = await transcodeForTv(file, (pct) => onStatus?.("transcode", pct));
  return { file: out, transcoded: true };
}
