import { readFileSync, existsSync } from "fs";
import { put, del } from "@vercel/blob";
import { MongoClient, ObjectId } from "mongodb";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function loadEnv() {
  const path = resolve(root, ".env");
  if (!existsSync(path)) throw new Error(".env missing");
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv();

const VIDEO_ID = process.argv[2] || "6b190db8afb991d228e6c150";
const FILE = process.argv[3] || resolve(root, "tmp/Desktop_video_1080p.mp4");
const NAME = process.argv[4] || "Desktop_video_1080p.mp4";

const token = process.env.BLOB_READ_WRITE_TOKEN;
const uri = process.env.MONGODB_URI;
if (!token) throw new Error("BLOB_READ_WRITE_TOKEN missing");
if (!uri) throw new Error("MONGODB_URI missing");

const buf = readFileSync(FILE);
const pathname = `videos/${Date.now()}-Desktop_video_1080p.mp4`;

console.log("Uploading", FILE, "bytes", buf.length, "->", pathname);

const blob = await put(pathname, buf, {
  access: "public",
  contentType: "video/mp4",
  token,
  addRandomSuffix: false,
});

console.log("Blob URL", blob.url);

const client = new MongoClient(uri);
await client.connect();
const db = client.db();
const col = db.collection("videos");
const old = await col.findOne({ _id: new ObjectId(VIDEO_ID) });
if (!old) {
  await client.close();
  throw new Error("video not found: " + VIDEO_ID);
}

await col.updateOne(
  { _id: old._id },
  {
    $set: {
      name: NAME,
      url: blob.url,
      size: buf.length,
      pathname: blob.pathname || pathname,
    },
  },
);

console.log("Mongo updated", VIDEO_ID);

if (old.url && old.url !== blob.url) {
  try {
    await del(old.url, { token });
    console.log("Old blob deleted");
  } catch (e) {
    console.warn("Old blob delete skipped:", e.message);
  }
}

await client.close();
console.log("Done");
