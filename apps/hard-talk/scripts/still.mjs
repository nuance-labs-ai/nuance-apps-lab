/**
 * Makes her still: one of her frames over the key green, keyed with the overlay's own keyer, as a WebP with
 * alpha that stands in her office, where her video will be, until her video plays.
 *
 *   node apps/hard-talk/scripts/still.mjs --from <frame.png> [--out apps/hard-talk/src/assets/mira.webp]
 *
 * The frame is one of hers, whole, from a real session that asked for the green screen (her <video> drawn
 * to a canvas). Pick one where she listens: eyes on the camera, mouth closed.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { keyFrame } from "@nuance-app-library/green-screen/views";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > -1 ? process.argv[at + 1] : fallback;
};
const FROM = arg("from", null);
const OUT = arg("out", join(APP, "src", "assets", "mira.webp"));
if (!FROM) {
  console.error("Pass --from <frame.png>: one of her frames over the key green.");
  process.exit(2);
}

const [width, height] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", FROM], { encoding: "utf8" })
  .trim()
  .split(",")
  .map(Number);
const rgba = execFileSync("ffmpeg", ["-v", "error", "-i", FROM, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 64 * 1024 * 1024 });
keyFrame(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength));

const dir = await mkdtemp(join(tmpdir(), "still-"));
try {
  const raw = join(dir, "still.rgba");
  const png = join(dir, "still.png");
  await writeFile(raw, rgba);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-i", raw, png]);
  execFileSync("cwebp", ["-quiet", "-q", "90", "-alpha_q", "100", "-m", "6", png, "-o", OUT]);
  console.log(`wrote ${OUT} (${width} x ${height}, ${(await readFile(OUT)).length} bytes)`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
