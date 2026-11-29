// Copy the exact reader WASM that ships with the pinned zxing-wasm version
// into Vite's public/ dir so it is served from the app origin (no CDN at runtime).
import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm");
const destDir = join(root, "public");
const dest = join(destDir, "zxing_reader.wasm");

mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);

const bytes = statSync(dest).size;
const hash = createHash("sha256").update(readFileSync(dest)).digest("hex");
console.log(`zxing_reader.wasm: ${bytes} bytes, sha256 ${hash}`);
console.log(`-> ${dest}`);
