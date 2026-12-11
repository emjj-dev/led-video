import { promises as fs } from "fs";
import path from "path";
import { ObjectId, type WithId } from "mongodb";
import { del } from "@vercel/blob";
import { getBlobAccess } from "@/lib/blob-config";
import { getDb, hasMongo } from "@/lib/mongodb";

/** Runtime uploads (dev). Prefer VIDEO_STORAGE=local → public/videos for deploy. */
export const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads");

/** Bundled/static clips shipped with the app (Blob blocked → temporary). */
export const LOCAL_VIDEOS_DIR = path.join(process.cwd(), "public", "videos");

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

/**
 * VIDEO_STORAGE=local → serve mp4 from /public/videos (no Blob).
 * Default is local while Vercel Blob Hobby store is blocked.
 * Set VIDEO_STORAGE=cloud to use Mongo + Blob again.
 */
export function useLocalVideos() {
  const mode = (process.env.VIDEO_STORAGE || "local").toLowerCase();
  return mode !== "cloud" && mode !== "mongodb+blob";
}

export type VideoItem = {
  id: string;
  name: string;
  url: string;
  size: number;
  createdAt: string;
  pathname?: string;
};

type VideoDoc = {
  name: string;
  url: string;
  size: number;
  pathname: string;
  createdAt: Date;
};

export async function ensureUploadDir() {
  const dir = useLocalVideos() ? LOCAL_VIDEOS_DIR : UPLOAD_DIR;
  await fs.mkdir(dir, { recursive: true });
}

export function localDir() {
  return useLocalVideos() ? LOCAL_VIDEOS_DIR : UPLOAD_DIR;
}

function localUrl(file: string) {
  const folder = useLocalVideos() ? "videos" : "uploads";
  return `/${folder}/${encodeURIComponent(file)}`;
}

export function sanitizeFilename(name: string) {
  const base = path.basename(name);
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, path.extname(base));
  const safeStem = stem
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  const safeExt = ext.replace(/[^\w.]+/g, "") || ".mp4";
  return `${safeStem || "video"}${safeExt}`.slice(0, 120);
}

export function extensionOf(filename: string) {
  return path.extname(filename).toLowerCase();
}

function mapDoc(doc: WithId<VideoDoc>): VideoItem {
  const id = doc._id.toString();
  const privateStore = getBlobAccess() === "private";
  return {
    id,
    name: doc.name,
    // Private blobs cannot be played by raw URL — proxy through our API
    url: privateStore ? `/api/videos/stream/${id}` : doc.url,
    size: doc.size,
    pathname: doc.pathname,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function getVideoById(id: string): Promise<(VideoItem & { blobUrl: string }) | null> {
  if (!hasMongo() || !ObjectId.isValid(id)) return null;
  const db = await getDb();
  const doc = await db.collection<VideoDoc>("videos").findOne({
    _id: new ObjectId(id),
  });
  if (!doc) return null;
  const mapped = mapDoc(doc);
  return { ...mapped, blobUrl: doc.url };
}

async function listLocalVideos(): Promise<VideoItem[]> {
  // Build-time manifest — required on Vercel (serverless has no public/ fs)
  try {
    const mod = await import("@/generated/local-videos.json");
    const manifest = (mod.default ?? mod) as VideoItem[];
    if (Array.isArray(manifest) && manifest.length > 0) {
      return manifest.map((v) => ({
        id: v.id,
        name: v.name,
        url: v.url.startsWith("/") ? v.url : localUrl(v.name),
        size: v.size || 0,
        createdAt: v.createdAt || new Date(0).toISOString(),
      }));
    }
  } catch {
    // manifest missing in fresh clone — fall through to fs
  }

  await ensureUploadDir();
  const dir = localDir();
  let files: string[] = [];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }

  const items = await Promise.all(
    files
      .filter((file) => ALLOWED_EXTENSIONS.has(extensionOf(file)))
      .map(async (file) => {
        const stats = await fs.stat(path.join(dir, file));
        return {
          id: file,
          name: file,
          url: localUrl(file),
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

async function listMongoVideos(): Promise<VideoItem[]> {
  const db = await getDb();
  const docs = await db
    .collection<VideoDoc>("videos")
    .find({})
    .sort({ createdAt: 1 })
    .toArray();
  return docs.map(mapDoc);
}

export async function listVideos(): Promise<VideoItem[]> {
  if (useLocalVideos()) return listLocalVideos();
  if (hasMongo()) return listMongoVideos();
  return listLocalVideos();
}

export async function createVideo(input: {
  name: string;
  url: string;
  size: number;
  pathname: string;
}): Promise<VideoItem> {
  if (!hasMongo()) {
    throw new Error("MONGODB_URI шаардлагатай");
  }

  const db = await getDb();
  const doc: VideoDoc = {
    name: input.name,
    url: input.url,
    size: input.size,
    pathname: input.pathname,
    createdAt: new Date(),
  };
  const result = await db.collection<VideoDoc>("videos").insertOne(doc);
  return {
    id: result.insertedId.toString(),
    name: doc.name,
    url: doc.url,
    size: doc.size,
    pathname: doc.pathname,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function deleteVideo(id: string): Promise<boolean> {
  if (!useLocalVideos() && hasMongo()) {
    if (!ObjectId.isValid(id)) return false;
    const db = await getDb();
    const collection = db.collection<VideoDoc>("videos");
    const doc = await collection.findOne({ _id: new ObjectId(id) });
    if (!doc) return false;

    await collection.deleteOne({ _id: doc._id });
    if (doc.url?.includes("blob.vercel-storage.com") || doc.pathname) {
      try {
        await del(doc.url);
      } catch {
        // blob may already be gone
      }
    }
    return true;
  }

  const safeName = path.basename(id);
  if (safeName !== id || !ALLOWED_EXTENSIONS.has(extensionOf(safeName))) {
    return false;
  }
  try {
    await fs.unlink(path.join(localDir(), safeName));
    return true;
  } catch {
    return false;
  }
}

export function usesCloudStorage() {
  if (useLocalVideos()) return false;
  return hasMongo();
}
