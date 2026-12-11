import { readdirSync, statSync, mkdirSync, writeFileSync, existsSync } from "fs";
import { resolve, dirname, extname, join } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const videosDir = resolve(root, "public", "videos");
const outDir = resolve(root, "src", "generated");
const outFile = resolve(outDir, "local-videos.json");

const ALLOWED = new Set([".mp4", ".webm", ".ogg", ".mov", ".avi"]);

mkdirSync(outDir, { recursive: true });

if (!existsSync(videosDir)) {
  writeFileSync(outFile, "[]\n");
  console.log("[local-videos] no public/videos — wrote empty manifest");
  process.exit(0);
}

const files = readdirSync(videosDir)
  .filter((f) => ALLOWED.has(extname(f).toLowerCase()))
  .sort((a, b) => a.localeCompare(b, "en"));

const items = files.map((file) => {
  const stats = statSync(join(videosDir, file));
  return {
    id: file,
    name: file,
    url: `/videos/${encodeURIComponent(file)}`,
    size: stats.size,
    createdAt: stats.mtime.toISOString(),
  };
});

writeFileSync(outFile, `${JSON.stringify(items, null, 2)}\n`);
console.log(`[local-videos] ${items.length} clip(s) → src/generated/local-videos.json`);
