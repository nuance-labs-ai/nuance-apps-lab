/**
 * Her room: her video over the green screen, keyed on the GPU and set in front of an office that is out of
 * focus, as a camera focused on her would see it.
 *
 * The office is a photograph with the lens blur already in it (`scripts/office.mjs`), drawn to cover the
 * frame exactly as the page's own <img> of it is, so the two line up. Her video goes over it whole, at its
 * own shape, where her <video> and her still are drawn (contain), so she is never cropped.
 *
 * The key is the green-screen package's (`keyAlpha`, `keyFrame`), as a shader: where green rises over the stronger of
 * red and blue by more than the threshold she fades out, and what is left loses the cast the screen threw
 * on it (`KEY` holds its two numbers, which are `keyAlpha`'s). Where she meets the room, a little of its light wraps over her edge, so she sits in it rather
 * than on it.
 *
 * Asking for the green screen is not getting it, so nothing of hers is drawn until one of her frames
 * proves green (`frameKind`, `createGreenWatch`); on anything else the page shows her video as it comes.
 */
import { createGreenWatch, frameKind } from "@nuance-app-library/green-screen/views";

/** Where green over the stronger of red and blue starts to fade her out, and how far the fade runs, in greenness (0 to 1): `keyAlpha`'s own. */
export const KEY = Object.freeze({ threshold: 0.28, softness: 0.14 });

/** How far the room's light reaches over her edge, in her video's pixels, and how strongly. */
const WRAP_PX = 5;
const WRAP = 0.42;
/** The canvas's largest side in device pixels: past this her video has no more detail to give. */
const MAX_SIDE = 1600;

const VERTEX = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// High precision where the GPU has it: at medium, a phone samples her frame up to half a pixel off.
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform sampler2D uHer;
uniform sampler2D uRoom;
uniform vec4 uHerBox;
uniform vec4 uRoomBox;
uniform vec2 uReach;
uniform vec2 uKey;
uniform float uWrap;

float keep(vec3 c) {
  return 1.0 - clamp((c.g - max(c.r, c.b) - uKey.x) / uKey.y, 0.0, 1.0);
}

void main() {
  vec3 room = texture2D(uRoom, uRoomBox.xy + vUv * uRoomBox.zw).rgb;
  vec2 at = (vUv - uHerBox.xy) / uHerBox.zw;
  if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) {
    gl_FragColor = vec4(room, 1.0);
    return;
  }
  vec3 her = texture2D(uHer, at).rgb;
  float alpha = keep(her);
  her.g = min(her.g, max(her.r, her.b));
  float around = 0.0;
  for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.7853982;
    vec2 step = vec2(cos(angle), sin(angle)) * uReach;
    around += keep(texture2D(uHer, at + step * 0.5).rgb) + keep(texture2D(uHer, at + step).rgb);
  }
  her = mix(her, room, uWrap * (1.0 - around / 16.0));
  gl_FragColor = vec4(mix(room, her, alpha), 1.0);
}`;

/**
 * Where a picture of `aspect` (width / height) sits in a frame of `frame`, as fractions of the frame:
 * whole and centred (contain), or filling it from the middle (cover, given as the part of the picture
 * that shows).
 */
export function fit(frame, aspect, how) {
  if (how === "contain") {
    if (frame > aspect) return [(1 - aspect / frame) / 2, 0, aspect / frame, 1];
    return [0, (1 - frame / aspect) / 2, 1, frame / aspect];
  }
  if (frame > aspect) return [0, (1 - aspect / frame) / 2, 1, aspect / frame];
  return [(1 - frame / aspect) / 2, 0, frame / aspect, 1];
}

/** The program, the triangle and the two textures on `gl`, or null if the shaders do not link. */
function prepare(gl) {
  const shader = (type, source) => {
    const one = gl.createShader(type);
    gl.shaderSource(one, source);
    gl.compileShader(one);
    return one;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // One triangle that covers the canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name) => gl.getUniformLocation(program, name);
  const at = { herBox: uniform("uHerBox"), roomBox: uniform("uRoomBox"), reach: uniform("uReach") };
  gl.uniform2f(uniform("uKey"), KEY.threshold, KEY.softness);
  gl.uniform1f(uniform("uWrap"), WRAP);
  gl.uniform1i(uniform("uHer"), 0);
  gl.uniform1i(uniform("uRoom"), 1);

  const texture = (unit) => {
    const one = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, one);
    // Any size, as WebGL 1 allows only without mipmaps and repeats.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return one;
  };
  // Her texture's size, so a frame of the same size is written into it in place.
  return { at, her: texture(0), room: texture(1), roomLoaded: false, herSize: "" };
}

/**
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas where her room is drawn
 * @param {HTMLVideoElement} options.video her video, over the green
 * @param {HTMLImageElement} options.room the office, as the page shows it
 * @param {() => void} [options.onLost] the GPU took the canvas back: it shows nothing until `onRestored`
 * @param {() => void} [options.onRestored] the canvas has her room on it again
 */
export function createBackdrop({ canvas, video, room, onLost = () => {}, onRestored = () => {} }) {
  const options = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" };
  const gl = canvas.getContext("webgl2", options) ?? canvas.getContext("webgl", options);
  /** What the GPU holds for her room; made again when a lost context comes back. */
  let gpu = gl ? prepare(gl) : null;
  if (!gpu) return { supported: false, start() {}, stop() {} };
  let lost = false;

  const loadRoom = () => {
    if (lost || !room.complete || room.naturalWidth === 0) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gpu.room);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, room);
    gpu.roomLoaded = true;
  };
  loadRoom();
  if (!gpu.roomLoaded) room.addEventListener("load", loadRoom, { once: true });

  /** The canvas's backing size: its laid-out size (never a transform's) at the screen's density, capped. */
  const size = () => {
    const density = Math.min(globalThis.devicePixelRatio || 1, 2);
    const scale = Math.min(density, MAX_SIDE / Math.max(1, canvas.clientWidth, canvas.clientHeight));
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  };

  /** Who hears that the canvas has her room on it: her first keyed frame, or the first after a restore. */
  let onDrawn = null;
  let drawn = false;
  const draw = () => {
    if (lost || !gpu.roomLoaded || video.readyState < 2 || !video.videoWidth) return;
    size();
    gl.viewport(0, 0, canvas.width, canvas.height);
    const frame = canvas.width / canvas.height;
    gl.uniform4f(gpu.at.herBox, ...fit(frame, video.videoWidth / video.videoHeight, "contain"));
    gl.uniform4f(gpu.at.roomBox, ...fit(frame, room.naturalWidth / room.naturalHeight, "cover"));
    gl.uniform2f(gpu.at.reach, WRAP_PX / video.videoWidth, WRAP_PX / video.videoHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.her);
    const herSize = `${video.videoWidth}x${video.videoHeight}`;
    if (herSize === gpu.herSize) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
    else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gpu.herSize = herSize;
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawn = true;
    const told = onDrawn;
    onDrawn = null;
    told?.();
  };

  /** A small copy of her frame, for the verdict on whether it is over the green. */
  const sample = document.createElement("canvas");
  sample.width = 64;
  sample.height = 58;
  const sampled = sample.getContext("2d", { willReadFrequently: true });

  let running = false;
  let handle = 0;
  let checking = null;
  const next = () => {
    if (!running) return;
    if (typeof video.requestVideoFrameCallback === "function") handle = video.requestVideoFrameCallback(frame);
    else handle = requestAnimationFrame(frame);
  };
  const frame = () => {
    if (!running) return;
    if (checking && video.readyState >= 2 && video.videoWidth) {
      sampled.drawImage(video, 0, 0, sample.width, sample.height);
      const verdict = checking.watch.see(frameKind(sampled.getImageData(0, 0, sample.width, sample.height).data, sample.width, sample.height));
      if (verdict) {
        const { onVerdict } = checking;
        checking = null;
        if (verdict !== "green") {
          running = false;
          onVerdict(verdict);
          return;
        }
        // Green is said once this frame, her first, is on the canvas.
        onDrawn = () => onVerdict("green");
        draw();
      }
    } else if (!checking) {
      draw();
    }
    next();
  };

  // A new size redraws at once from her current frame, so the room never stretches while the page moves.
  const resized = new ResizeObserver(() => {
    if (running && !checking && drawn) draw();
  });
  resized.observe(canvas);

  canvas.addEventListener("webglcontextlost", (event) => {
    // Asked back: the browser restores the context when it can, and her frames carry on drawing then.
    event.preventDefault();
    lost = true;
    onLost();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    gpu = prepare(gl);
    if (!gpu) return;
    lost = false;
    loadRoom();
    onDrawn ??= onRestored;
    if (running && !checking) draw();
  });

  return {
    supported: true,
    /**
     * Read her frames until one says whether she is over the green, then draw her room from each new one.
     *
     * @param {{onVerdict: (verdict: "green"|"ordinary"|"timeout") => void}} options
     */
    start({ onVerdict }) {
      checking = { watch: createGreenWatch(), onVerdict };
      onDrawn = null;
      drawn = false;
      if (running) return;
      running = true;
      next();
    },
    /** Stop drawing; the canvas keeps her last frame, for the page to fade out. */
    stop() {
      running = false;
      checking = null;
      onDrawn = null;
      if (typeof video.cancelVideoFrameCallback === "function") video.cancelVideoFrameCallback(handle);
      cancelAnimationFrame(handle);
    },
  };
}
