/**
 * Makes the room she sits in: an office photograph thrown out of focus, as a
 * camera focused on her would see it. The blur is a lens's, not a smear: each
 * point spreads into a disc, in linear light, and the brightest points (the
 * ceiling lights, the windows) bloom into soft highlights.
 *
 *   node apps/hard-talk/scripts/office.mjs --from <office image> [--radius 9] [--size 768] [--out apps/hard-talk/src/assets/office.webp]
 *
 * The photograph is a stock office picture under a licence that allows
 * commercial use without attribution.
 * `--radius` is the disc's radius in the photograph's own pixels.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > -1 ? process.argv[at + 1] : fallback;
};
const FROM = arg("from", null);
const RADIUS = Number(arg("radius", 9));
const SIZE = Number(arg("size", 768));
const OUT = arg("out", join(APP, "src", "assets", "office.webp"));
if (!FROM) {
  console.error("Pass --from <office image>: the scene library's office (see this file's header).");
  process.exit(2);
}

/** Runs in the page: the photograph at `size`, through a disc of `radius` (its own pixels), as a PNG data URL. */
async function defocus({ src, size, radius }) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  // Square, from the middle.
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size);
  const data = pixels.data;

  // Linear light, with the brightest points lifted so they bloom as a lens's highlights do.
  const toLinear = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const toSrgb = (c) => {
    const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  };
  const n = size * size;
  const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i += 1) {
    const r = toLinear(data[i * 4]);
    const g = toLinear(data[i * 4 + 1]);
    const b = toLinear(data[i * 4 + 2]);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lift = luma > 0.7 ? 1 + 2.5 * ((luma - 0.7) / 0.3) : 1;
    planes[0][i] = r * lift;
    planes[1][i] = g * lift;
    planes[2][i] = b * lift;
  }

  // The disc as rows: for each row offset, how far the disc reaches either side. Each pixel then sums one
  // span per row from that row's running total, so a wide disc costs its height, not its area.
  const r = Math.max(1, Math.round((radius * size) / side));
  const reach = [];
  let taps = 0;
  for (let dy = -r; dy <= r; dy += 1) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    reach.push(dx);
    taps += 2 * dx + 1;
  }
  const out = planes.map(() => new Float32Array(n));
  const prefix = new Float32Array(size + 1);
  for (let c = 0; c < 3; c += 1) {
    const src = planes[c];
    const dst = out[c];
    for (let y = 0; y < size; y += 1) {
      // Clamped at the edges: the photograph carries on as its own border.
      for (let k = -r; k <= r; k += 1) {
        const row = Math.min(size - 1, Math.max(0, y + k)) * size;
        const dx = reach[k + r];
        prefix[0] = 0;
        for (let x = 0; x < size; x += 1) prefix[x + 1] = prefix[x] + src[row + x];
        for (let x = 0; x < size; x += 1) {
          const lo = x - dx;
          const hi = x + dx;
          let sum = prefix[Math.min(size, Math.max(0, hi + 1))] - prefix[Math.max(0, Math.min(size, lo))];
          if (lo < 0) sum += -lo * src[row];
          if (hi > size - 1) sum += (hi - size + 1) * src[row + size - 1];
          dst[y * size + x] += sum;
        }
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    // Highlights past white roll off rather than clip into flat patches.
    for (let c = 0; c < 3; c += 1) {
      const v = out[c][i] / taps;
      data[i * 4 + c] = toSrgb(v > 0.8 ? 0.8 + (1 - Math.exp(-(v - 0.8) * 2.5)) * 0.2 : v);
    }
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

const type = { ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" }[extname(FROM).toLowerCase()] ?? "image/webp";
const src = `data:${type};base64,${(await readFile(FROM)).toString("base64")}`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const png = await page.evaluate(defocus, { src, size: SIZE, radius: RADIUS });
  const dir = await mkdtemp(join(tmpdir(), "office-"));
  try {
    const raw = join(dir, "office.png");
    await writeFile(raw, Buffer.from(png.split(",")[1], "base64"));
    // A blurred photograph has no fine detail for WebP to lose, so a high quality costs little.
    execFileSync("cwebp", ["-quiet", "-q", "88", "-m", "6", raw, "-o", OUT]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  console.log(`wrote ${OUT} (${SIZE} px, a disc of ${RADIUS} px in the photograph's own pixels)`);
} finally {
  await browser.close();
}
