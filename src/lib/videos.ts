import { promises as fs } from "fs";
import path from "path";

export const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads");

export const ALLOWED_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "video/x-msvideo",
]);

export const ALLOWED_EXTENSIONS = new Set([
  ".mp4",
  ".webm",
  ".ogg",
  ".mov",
  ".avi",
]);

export type VideoItem = {
  id: string;
  name: string;
  url: string;
  size: number;
  createdAt: string;
};

export async function ensureUploadDir() {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
}

export function sanitizeFilename(name: string) {
  const base = path.basename(name);
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, path.extname(base));
  const safeStem = stem.replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  const safeExt = ext.replace(/[^\w.]+/g, "") || ".mp4";
  return `${safeStem || "video"}${safeExt}`.slice(0, 120);
}

export function extensionOf(filename: string) {
  return path.extname(filename).toLowerCase();
}

export async function listVideos(): Promise<VideoItem[]> {
  await ensureUploadDir();
  const files = await fs.readdir(UPLOAD_DIR);

  const items = await Promise.all(
    files
      .filter((file) => ALLOWED_EXTENSIONS.has(extensionOf(file)))
      .map(async (file) => {
        const stats = await fs.stat(path.join(UPLOAD_DIR, file));
        return {
          id: file,
          name: file,
          url: `/uploads/${encodeURIComponent(file)}`,
          size: stats.size,
          createdAt: stats.mtime.toISOString(),
        } satisfies VideoItem;
      }),
  );

  return items.sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}
