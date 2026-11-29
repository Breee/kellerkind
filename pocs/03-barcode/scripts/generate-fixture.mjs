// Generate deterministic fake-camera video for Chromium's
// --use-file-for-fake-video-capture. EAN-13 via `bwip-js`, video assembly via
// the ffmpeg-static dev binary (not shipped to the browser).
//
// NOTE: the example code from the task brief, 4006040197219, has an invalid
// EAN-13 check digit (weighted sum 72 -> check digit 8, not 9). bwip-js refuses
// to render it, and ZXing would refuse to decode it, so the valid code
// 4006040197218 is used here. See README.
import { spawnSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import bwipjs from "bwip-js";
import ffmpegPath from "ffmpeg-static";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = join(root, "fixtures");
const TEXT = "4006040197218";

function ffmpeg(args, label) {
  const r = spawnSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    encoding: "utf8",
  });
  if (r.status !== 0) {
    throw new Error(`${label} failed (exit ${r.status}):\n${r.stderr}`);
  }
}

const png = join(fixtures, "ean13.png");
const image = await bwipjs.toBuffer({
  bcid: "ean13",
  text: TEXT,
  scale: 8,
  height: 18,
  padding: 8,
  includetext: true,
  textsize: 16,
  backgroundcolor: "FFFFFF",
  barcolor: "000000",
});
writeFileSync(png, image);
console.log(`EAN-13 content: ${TEXT}`);
console.log(`ean13.png: ${statSync(png).size} bytes (${image.readUInt32BE(16)}x${image.readUInt32BE(20)})`);

const baseVf = [
  "scale=640:480:force_original_aspect_ratio=decrease:flags=lanczos",
  "pad=640:480:(ow-iw)/2:(oh-ih)/2:color=white",
];
// Dim cellar approximation: luma * 0.25, additive noise and a small blur.
const dimVf = "lutyuv=y=val*0.25:u=128:v=128,noise=alls=12:allf=t+u,gblur=sigma=0.8";

for (const [name, extra] of [
  ["ean13.mjpeg", ""],
  ["ean13-dim.mjpeg", dimVf],
]) {
  const out = join(fixtures, name);
  const vf = [...baseVf, extra, "format=yuv420p"].filter(Boolean).join(",");
  ffmpeg(
    [
      "-loop", "1", "-framerate", "30", "-i", png,
      "-vf", vf,
      "-t", "1", "-r", "30",
      "-c:v", "mjpeg", "-q:v", "2", "-f", "mjpeg", out,
    ],
    name,
  );
  const bytes = statSync(out).size;
  console.log(`${name}: ${bytes} bytes (640x480, 30 fps, 30 frames, MJPEG q=2)`);
  console.log(`  first bytes: ${readFileSync(out).subarray(0, 4).toString("hex")} (ffd8 = JPEG SOI)`);
}
