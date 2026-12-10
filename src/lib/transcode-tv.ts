"use client";

/**
 * ffmpeg.wasm is loaded from CDN at runtime so Turbopack never bundles
 * its dynamic `new Worker(new URL(classWorkerURL, …))` (breaks `next build`).
 */

const FFMPEG_BASE =
  "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm";
const CORE_BASE =
  "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
const UTIL_URL = "https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/+esm";
const FFMPEG_URL = "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/+esm";

const PROBE_TIMEOUT_MS = 4000;

type ProgressEvent = { progress: number };

type FFmpegLike = {
  loaded: boolean;
  load: (config: Record<string, string>) => Promise<boolean>;
  on: (event: "progress", cb: (e: ProgressEvent) => void) => void;
  off: (event: "progress", cb: (e: ProgressEvent) => void) => void;
  writeFile: (name: string, data: Uint8Array) => Promise<void>;
  readFile: (name: string) => Promise<Uint8Array | string>;
  deleteFile: (name: string) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
};

type FFmpegCtor = new () => FFmpegLike;
type UtilMod = {
  fetchFile: (file: File | string) => Promise<Uint8Array>;
  toBlobURL: (url: string, type: string) => Promise<string>;
};

let ffmpegSingleton: FFmpegLike | null = null;
let loadPromise: Promise<FFmpegLike> | null = null;
let utilMod: UtilMod | null = null;
let FFmpegCtor: FFmpegCtor | null = null;

async function loadCdnModule<T>(url: string): Promise<T> {
  const dynamicImport = new Function(
    "u",
    "return import(/* webpackIgnore: true */ u)",
  ) as (u: string) => Promise<T>;
  return dynamicImport(url);
}

async function getLibs() {
  if (!FFmpegCtor || !utilMod) {
    const [ffmpegPkg, utilPkg] = await Promise.all([
      loadCdnModule<{ FFmpeg: FFmpegCtor }>(FFMPEG_URL),
      loadCdnModule<UtilMod>(UTIL_URL),
    ]);
    FFmpegCtor = ffmpegPkg.FFmpeg;
    utilMod = utilPkg;
  }
  return { FFmpeg: FFmpegCtor, util: utilMod };
}

async function getFFmpeg(): Promise<FFmpegLike> {
  if (ffmpegSingleton?.loaded) return ffmpegSingleton;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const { FFmpeg, util } = await getLibs();
    const ffmpeg = new FFmpeg();
    await ffmpeg.load({
      classWorkerURL: await util.toBlobURL(
        `${FFMPEG_BASE}/worker.js`,
        "text/javascript",
      ),
      coreURL: await util.toBlobURL(
        `${CORE_BASE}/ffmpeg-core.js`,
        "text/javascript",
      ),
      wasmURL: await util.toBlobURL(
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
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error("metadata timeout"));
      }, timeoutMs);

      const cleanup = () => {
        window.clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
      };

      video.onloadedmetadata = () => {
        cleanup();
        resolve();
      };
      video.onerror = () => {
        cleanup();
        reject(new Error("Видео metadata уншигдсангүй"));
      };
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

/** Only when we know the file is above 1080p. Unknown / timeout → skip. */
export function needsTvTranscode(width: number, height: number) {
  if (!width || !height) return false;
  return width > 1920 || height > 1080;
}

function tvOutputName(originalName: string) {
  const base = originalName.replace(/\.[^.]+$/, "") || "video";
  const safe = base.replace(/[^\w.-]+/g, "_").slice(0, 80) || "video";
  return `${safe}_1080p.mp4`;
}

async function runTranscode(
  ffmpeg: FFmpegLike,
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

export async function transcodeForTv(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<File> {
  const { util } = await getLibs();
  const ffmpeg = await getFFmpeg();

  const progressHandler = ({ progress }: ProgressEvent) => {
    if (!Number.isFinite(progress)) return;
    onProgress?.(Math.round(Math.min(1, Math.max(0, progress)) * 100));
  };
  ffmpeg.on("progress", progressHandler);

  const ext = (file.name.match(/\.[^.]+$/)?.[0] || ".mp4").toLowerCase();
  const inputName = `input${
    ext === ".mp4" ||
    ext === ".mov" ||
    ext === ".webm" ||
    ext === ".avi" ||
    ext === ".ogg"
      ? ext
      : ".mp4"
  }`;
  const outputName = "output.mp4";

  try {
    await ffmpeg.writeFile(inputName, await util.fetchFile(file));

    try {
      await runTranscode(ffmpeg, inputName, outputName, true);
    } catch {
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
 * Transcode >1080p to TV-safe 1080p. Probe has a hard timeout so large
 * 1080p files never block upload. On any failure, returns the original.
 */
export async function prepareVideoForTv(
  file: File,
  onStatus?: (status: "probe" | "transcode" | "skip", pct?: number) => void,
): Promise<{ file: File; transcoded: boolean; warning?: string }> {
  onStatus?.("probe");
  let width = 0;
  let height = 0;
  try {
    ({ width, height } = await probeVideoSize(file));
  } catch {
    // Timeout / unreadable metadata — upload original immediately
    onStatus?.("skip");
    return { file, transcoded: false };
  }

  if (!needsTvTranscode(width, height)) {
    onStatus?.("skip");
    return { file, transcoded: false };
  }

  onStatus?.("transcode", 0);
  try {
    const out = await transcodeForTv(file, (pct) =>
      onStatus?.("transcode", pct),
    );
    return { file: out, transcoded: true };
  } catch (err) {
    const warning =
      err instanceof Error
        ? `1080p хөрвүүлэлт амжилтгүй (${err.message}) — эх файлыг upload хийлээ`
        : "1080p хөрвүүлэлт амжилтгүй — эх файлыг upload хийлээ";
    onStatus?.("skip");
    return { file, transcoded: false, warning };
  }
}
