export const ALLOWED_TYPES = [
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "video/x-msvideo",
] as const;

export const ALLOWED_TYPE_SET = new Set<string>(ALLOWED_TYPES);

export const ALLOWED_EXTENSIONS = new Set([
  ".mp4",
  ".webm",
  ".ogg",
  ".mov",
  ".avi",
]);

export const BLOB_PREFIX = "videos/";

export type VideoItem = {
  id: string;
  name: string;
  url: string;
  size: number;
  createdAt: string;
};

export function extensionOf(filename: string) {
  const i = filename.lastIndexOf(".");
  return i >= 0 ? filename.slice(i).toLowerCase() : "";
}

export function sanitizeFilename(name: string) {
  const base = name.split(/[/\\]/).pop() || "video.mp4";
  const ext = extensionOf(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const safeStem = stem
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  const safeExt = ext.replace(/[^\w.]+/g, "") || ".mp4";
  return `${safeStem || "video"}${safeExt}`.slice(0, 120);
}

export function makeUploadPathname(originalName: string) {
  const safe = sanitizeFilename(originalName || "video.mp4");
  const ext = extensionOf(safe);
  const safeBase = ext ? safe.slice(0, -ext.length) : safe;
  return `${BLOB_PREFIX}${Date.now()}-${safeBase || "video"}${ext || ".mp4"}`;
}
