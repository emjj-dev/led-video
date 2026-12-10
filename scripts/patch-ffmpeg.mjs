import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(
  root,
  "node_modules/@ffmpeg/ffmpeg/dist/esm/classes.js",
);

if (!existsSync(target)) {
  console.warn("[patch-ffmpeg] @ffmpeg/ffmpeg not installed — skip");
  process.exit(0);
}

const broken = `            this.#worker = classWorkerURL ?
                new Worker(new URL(classWorkerURL, import.meta.url), {
                    type: "module",
                }) :
                // We need to duplicated the code here to enable webpack
                // to bundle worekr.js here.
                new Worker(new URL("./worker.js", import.meta.url), {
                    type: "module",
                });`;

const fixed = `            // Turbopack cannot resolve dynamic classWorkerURL — always use bundled worker
            this.#worker = new Worker(new URL("./worker.js", import.meta.url), {
                type: "module",
            });`;

let src = readFileSync(target, "utf8");
if (src.includes("Turbopack cannot resolve dynamic classWorkerURL")) {
  console.log("[patch-ffmpeg] already patched");
  process.exit(0);
}
if (!src.includes(broken)) {
  console.warn(
    "[patch-ffmpeg] unexpected @ffmpeg/ffmpeg classes.js — skip (manual check)",
  );
  process.exit(0);
}

writeFileSync(target, src.replace(broken, fixed));
console.log("[patch-ffmpeg] patched Turbopack Worker URL");
