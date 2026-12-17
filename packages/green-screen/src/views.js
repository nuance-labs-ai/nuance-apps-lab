/**
 * The persona's video over a green screen: two ways to draw it, the keying, and how to tell whether a frame is over the green.
 *
 * Two views share one contract, `{name, element, start(), stop(), destroy()}`:
 *
 * - **round** — her video in a circle with the conic ring, as in the mockups.
 *   The default, and the only one a session on npm's SDK can use today.
 * - **keyed** — her video over a green screen with the green taken out on a
 *   canvas, so she stands on the page with no box around her. The runtime
 *   sends her over pure green (`#00FF00`) when the conversation asks with
 *   `green_screen: true`. The SDK option for it,
 *   `greenScreen`, is in the SDK from 0.35,
 *   and a deployment that does not offer it answers HTTP 400
 *   `green_screen_not_offered`. `greenScreenRefused` recognises that answer so
 *   the page can fall back to round, and `greenShare` tells whether the frames
 *   that came really are over the green: asked and not honoured, keyed would
 *   draw her ordinary background as a box.
 *
 * The keying itself is a pure function over pixels.
 */

/** The code a deployment answers when it does not offer the green screen. */
export const NOT_OFFERED = "green_screen_not_offered";

/** The pure green the runtime renders her over. */
export const GREEN = Object.freeze({ r: 0, g: 255, b: 0 });

/**
 * How transparent one pixel should be, 0 (keyed out) to 255 (kept).
 *
 * Greenness is how far green rises above the stronger of red and blue. Her
 * skin, hair and clothes have little; the screen has nearly all of it. Between
 * `threshold` and `threshold + softness` the edge fades, which keeps her hair
 * from a hard, jagged outline.
 */
export function keyAlpha(r, g, b, { threshold = 0.28, softness = 0.14 } = {}) {
  const greenness = (g - Math.max(r, b)) / 255;
  if (greenness <= threshold) return 255;
  if (greenness >= threshold + softness) return 0;
  return Math.round(255 * (1 - (greenness - threshold) / softness));
}

/**
 * Keys a frame's RGBA pixels in place, and takes the green cast ("spill") off
 * every pixel left: green above the stronger of red and blue is pulled down to
 * it. Her skin, hair and clothes have none, so they are untouched; the screen's
 * light on her edges does, and kept whole it draws a thin green rim along her
 * hair and shoulders on a dark page. Every pixel left loses it, not only the
 * half-kept ones.
 *
 * @param {Uint8ClampedArray} data RGBA bytes, as `getImageData` gives them
 */
export function keyFrame(data, options) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const alpha = keyAlpha(r, g, b, options);
    if (alpha < 255) data[i + 3] = Math.min(data[i + 3], alpha);
    const most = Math.max(r, b);
    if (g > most) data[i + 1] = most;
  }
  return data;
}

/**
 * How much of a frame's border is the key green, 0 to 1: the share of pixels
 * in the bands along its top and sides that `keyAlpha` takes out entirely.
 * The bottom is left out, since her shoulders reach it.
 *
 * **Asking for the green screen is not getting it.** npm's SDK drops the
 * option, and a runtime may not honour it, and either way her frames arrive
 * over her ordinary background: keyed, that is a square box with nothing taken
 * out. Her border is where the screen shows whatever she does in the middle,
 * so a page can read this off a few frames and go back to round when it is low.
 *
 * @param {Uint8ClampedArray} data RGBA bytes, as `getImageData` gives them
 * @param {number} width
 * @param {number} height
 * @param {number} [band] how many pixels in from each edge count as border
 */
export function greenShare(data, width, height, band = Math.max(1, Math.round(Math.min(width, height) / 16))) {
  let green = 0;
  let all = 0;
  for (let y = 0; y < height; y += 1) {
    const edgeRow = y < band;
    for (let x = 0; x < width; x += 1) {
      if (!edgeRow && x >= band && x < width - band) continue;
      const i = (y * width + x) * 4;
      all += 1;
      if (keyAlpha(data[i], data[i + 1], data[i + 2]) === 0) green += 1;
    }
  }
  return all === 0 ? 0 : green / all;
}

/** How much of her border must be the key green for a frame to count as green. */
export const GREEN_SHARE = 0.6;
/** Darker than this on average, a frame has nothing in it yet. */
const BLACK_LUMA = 10;

/**
 * What one of her frames shows: `"black"` (nothing yet: a green-screen start
 * opens on about 1.5 s of black frames), `"green"` (her over the key green),
 * or `"ordinary"` (her own background).
 *
 * @param {Uint8ClampedArray} data RGBA bytes
 * @param {number} width
 * @param {number} height
 */
export function frameKind(data, width, height) {
  let luma = 0;
  for (let i = 0; i < data.length; i += 4) luma += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
  if (luma / Math.max(1, width * height) < BLACK_LUMA) return "black";
  return greenShare(data, width, height) >= GREEN_SHARE ? "green" : "ordinary";
}

/**
 * The verdict on whether her frames come over the key green, a frame at a
 * time: `"green"` on the first green frame; `"ordinary"` after
 * `ordinaryFrames` real frames in a row with no green (her own background,
 * as on an older runtime); `"timeout"` when `timeoutMs` pass from
 * the first frame with neither. Black frames decide nothing.
 *
 * @param {{ordinaryFrames?: number, timeoutMs?: number, now?: () => number}} [options]
 */
export function createGreenWatch({ ordinaryFrames = 8, timeoutMs = 12_000, now = () => globalThis.performance.now() } = {}) {
  let first = null;
  let ordinary = 0;
  let verdict = null;
  return {
    /** One frame seen; the verdict once there is one, else null. */
    see(kind) {
      if (verdict) return verdict;
      const at = now();
      first ??= at;
      if (kind === "green") return (verdict = "green");
      ordinary = kind === "ordinary" ? ordinary + 1 : 0;
      if (ordinary >= ordinaryFrames) return (verdict = "ordinary");
      if (at - first >= timeoutMs) return (verdict = "timeout");
      return null;
    },
    get verdict() {
      return verdict;
    },
  };
}

/**
 * Whether a failed start was the deployment saying it does not offer the green
 * screen, so the page should start again with the round view.
 */
export function greenScreenRefused(error) {
  if (!error) return false;
  const status = Number(error.status ?? error.statusCode);
  const code = String(error.code ?? error.body?.code ?? error.body?.detail?.code ?? "");
  if (code === NOT_OFFERED) return true;
  return (status === 400 || status === 0 || Number.isNaN(status)) && String(error.message ?? "").includes(NOT_OFFERED);
}

/**
 * Her video in a circle. The `<video>` itself lives in the page (light DOM)
 * and is slotted in, so `document.querySelector("video")` still finds it.
 *
 * @param {Document} doc
 * @param {{poster?: string}} [options]
 */
export function createRoundView(doc, { poster } = {}) {
  const element = doc.createElement("div");
  element.className = "face";
  const img = doc.createElement("img");
  img.className = "poster";
  img.alt = "";
  if (poster) img.src = poster;
  const slot = doc.createElement("slot");
  slot.name = "face";
  element.append(img, slot);
  return {
    name: "round",
    element,
    setPoster(url) {
      img.src = url;
    },
    start() {},
    stop() {},
    destroy() {
      element.remove();
    },
  };
}

/**
 * Her video with the green keyed out, drawn on a canvas.
 *
 * **Never a raw frame.** The canvas only ever holds keyed frames, and her
 * `<video>` is not drawn at all. Until her first keyed frame is drawn, her
 * still cut-out (`still`, an RGBA image) stands where she will be; then the two
 * cross-fade.
 *
 * `verify()` is for a call that asked for the green screen and cannot know it
 * got it: npm's SDK drops the option, a runtime may not honour it, and a
 * start opens on black frames. It reads every new frame of hers
 * (`requestVideoFrameCallback`, so the verdict can come on frame one) and says
 * `"green"`, `"ordinary"` or `"timeout"` (`createGreenWatch`). On green the
 * same frame is the first one keyed. On anything else nothing of hers was
 * drawn, and the page can go round.
 *
 * @param {Document} doc
 * @param {{video: () => HTMLVideoElement|null, still?: string, size?: number}} options
 */
/** The keyed canvas's side, in pixels, at her designed size. */
export const KEYED_CANVAS = 360;

export function createKeyedView(doc, { video, still, size = KEYED_CANVAS }) {
  const element = doc.createElement("div");
  element.className = "cutout";
  const img = doc.createElement("img");
  img.className = "poster";
  img.alt = "";
  if (still) img.src = still;
  const canvas = doc.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  element.append(img, canvas);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  /** A small copy of each frame, for the verdict. */
  const sample = doc.createElement("canvas");
  sample.width = 64;
  sample.height = 58;
  const sampled = sample.getContext("2d", { willReadFrequently: true });

  let running = false;
  let handle = 0;
  /** While verifying: the watch, and who hears its verdict. */
  let checking = null;
  const draw = () => {
    if (!running) return;
    const source = video();
    if (source && source.readyState >= 2 && source.videoWidth > 0 && context) {
      if (checking) {
        sampled.drawImage(source, 0, 0, sample.width, sample.height);
        const verdict = checking.watch.see(frameKind(sampled.getImageData(0, 0, sample.width, sample.height).data, sample.width, sample.height));
        if (verdict && verdict !== "green") {
          const { onVerdict } = checking;
          checking = null;
          running = false;
          onVerdict(verdict);
          return;
        }
        if (verdict === "green") {
          const { onVerdict } = checking;
          checking = null;
          // This frame is the first one drawn: keyed, below.
          queueMicrotask(() => onVerdict("green"));
        }
      }
      if (!checking) {
        // Cover the square from the middle of her frame, as object-fit: cover would.
        const side = Math.min(source.videoWidth, source.videoHeight);
        const sx = (source.videoWidth - side) / 2;
        const sy = (source.videoHeight - side) / 2;
        context.clearRect(0, 0, size, size);
        context.drawImage(source, sx, sy, side, side, 0, 0, size, size);
        const frame = context.getImageData(0, 0, size, size);
        keyFrame(frame.data);
        context.putImageData(frame, 0, 0);
        element.classList.add("live");
      }
    }
    schedule();
  };
  const schedule = () => {
    const source = video();
    if (source?.requestVideoFrameCallback) handle = source.requestVideoFrameCallback(draw);
    else handle = requestAnimationFrame(draw);
  };

  return {
    name: "keyed",
    element,
    setPoster(url) {
      img.src = url;
    },
    start() {
      if (running) return;
      running = true;
      schedule();
    },
    /**
     * Start, but draw nothing of hers until a frame proves green.
     *
     * @param {{onVerdict: (verdict: "green"|"ordinary"|"timeout") => void, ordinaryFrames?: number, timeoutMs?: number}} options
     */
    verify({ onVerdict, ordinaryFrames, timeoutMs }) {
      checking = { watch: createGreenWatch({ ordinaryFrames, timeoutMs }), onVerdict };
      this.start();
    },
    stop() {
      running = false;
      const source = video();
      if (source?.cancelVideoFrameCallback) source.cancelVideoFrameCallback(handle);
      cancelAnimationFrame(handle);
      element.classList.remove("live");
    },
    /** A canvas of `next` pixels a side, for a bigger or smaller picture of her: drawn afresh from her next frame. */
    resize(next) {
      const n = Math.round(Number(next));
      if (!Number.isFinite(n) || n < 64 || n === size) return;
      size = n;
      canvas.width = n;
      canvas.height = n;
    },
    get size() {
      return size;
    },
    destroy() {
      this.stop();
      element.remove();
    },
  };
}
