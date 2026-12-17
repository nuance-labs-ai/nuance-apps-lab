/**
 * The lab's strip chart: the last half minute of what the attention model
 * decided, scrolling left.
 *
 * Lanes, top to bottom: the pose as a band (held work hatched over it), the
 * pull as a line with the two thresholds it is weighed against, the glance,
 * and three rows of marks: the person speaking, the persona speaking, and
 * the worker's steps. A change of pose is a hairline through every lane.
 *
 * Where things fall (time to x, value to y, which samples are in the window,
 * where the pose flips) is plain functions, so it is tested without a
 * canvas. `createChart` is the only part that draws.
 */

/** @typedef {import("./contract.js").LabFrame} LabFrame */

/** How much time the chart shows. */
export const WINDOW_MS = 30000;
/** The pull lane's scale reaches at least this far; the model lets the pull rise to one and a half times `pullUp`. */
export const PULL_SPAN = 1.5;

/** Room for the lanes' names on the left, and for the thresholds' values and the clock on the right. */
const GUTTER = Object.freeze({ left: 50, right: 38 });
/** A chart shorter than this draws the pose and the pull alone. */
const FULL_FROM = 200;
const AXIS = 18;
const TYPE = 12;

/**
 * What the chart keeps of a frame.
 * @typedef {object} Sample
 * @property {number} t
 * @property {boolean} depth
 * @property {boolean} held
 * @property {number} pull
 * @property {number} glance
 * @property {boolean} user
 * @property {boolean} agent
 * @property {boolean} step a tool call ran at this moment
 */

/**
 * @typedef {object} Lane a horizontal strip of the chart, in CSS pixels
 * @property {number} top
 * @property {number} height
 */

/**
 * @typedef {object} Lanes
 * @property {{left: number, right: number, width: number}} plot where time is drawn, between the gutters
 * @property {boolean} full all lanes, or the pose and the pull alone
 * @property {Lane} pose
 * @property {Lane} pull
 * @property {Lane | null} glance
 * @property {Lane | null} user
 * @property {Lane | null} agent
 * @property {Lane | null} work
 * @property {Lane} axis
 * @property {number} foot where the last lane ends: flips and the time grid run down to here
 */

/**
 * @param {LabFrame} frame
 * @returns {Sample}
 */
export function sample(frame) {
  const { meters } = frame;
  return {
    t: frame.t,
    depth: meters.depth > 0,
    held: meters.held > 0,
    pull: meters.pull,
    glance: meters.glance,
    user: meters.user > 0,
    agent: meters.agent > 0,
    step: frame.signal?.type === "work.step",
  };
}

/**
 * Adds a sample to the ones kept and lets go of those that have scrolled out, in place. One sample older than
 * the window stays, so the lanes are drawn from the chart's left edge. A sample from before the last one is
 * a new call: the chart starts over.
 *
 * @param {Sample[]} samples in time order
 * @param {Sample} next
 * @param {number} [windowMs]
 * @returns {Sample[]} the same array
 */
export function keep(samples, next, windowMs = WINDOW_MS) {
  if (samples.length && next.t < samples[samples.length - 1].t) samples.length = 0;
  samples.push(next);
  const from = next.t - windowMs;
  let old = 0;
  while (old + 1 < samples.length && samples[old + 1].t <= from) old += 1;
  if (old > 0) samples.splice(0, old);
  return samples;
}

/**
 * The lanes for a chart of some size.
 *
 * @param {number} width CSS pixels
 * @param {number} height CSS pixels
 * @returns {Lanes}
 */
export function lanes(width, height) {
  const plotWidth = Math.max(0, width - GUTTER.left - GUTTER.right);
  const plot = { left: GUTTER.left, right: GUTTER.left + plotWidth, width: plotWidth };
  const axis = { top: Math.max(0, height - AXIS), height: AXIS };
  if (height < FULL_FROM) {
    const pose = { top: 0, height: 18 };
    const pullTop = pose.height + 10;
    const pull = { top: pullTop, height: Math.max(8, axis.top - 6 - pullTop) };
    return { plot, full: false, pose, pull, glance: null, user: null, agent: null, work: null, axis, foot: pull.top + pull.height };
  }
  const pose = { top: 0, height: 22 };
  const row = 16;
  const gap = 12;
  // The marks' rows and the gaps take what they need; the pull gets the rest, after a glance lane that
  // never grows past the height it reads well at.
  const rest = axis.top - 4 - (pose.height + gap + gap + 10 + row * 3);
  const glanceHeight = Math.max(12, Math.min(44, Math.round(rest * 0.3)));
  const pull = { top: pose.height + gap, height: Math.max(12, rest - glanceHeight) };
  const glance = { top: pull.top + pull.height + gap, height: glanceHeight };
  const user = { top: glance.top + glance.height + 10, height: row };
  const agent = { top: user.top + row, height: row };
  const work = { top: agent.top + row, height: row };
  return { plot, full: true, pose, pull, glance, user, agent, work, axis, foot: work.top + work.height };
}

/**
 * Where a moment falls across the plot: now at its right edge, `windowMs` ago at its left.
 *
 * @param {number} t
 * @param {number} now
 * @param {{left: number, width: number}} plot
 * @param {number} [windowMs]
 * @returns {number}
 */
export function timeToX(t, now, plot, windowMs = WINDOW_MS) {
  return plot.left + plot.width * (1 - (now - t) / windowMs);
}

/**
 * Where a value falls in a lane: 0 at its foot, `top` at its head. Values outside are drawn at the edge.
 *
 * @param {number} value
 * @param {Lane} lane
 * @param {number} [top]
 * @returns {number}
 */
export function valueToY(value, lane, top = 1) {
  const share = top > 0 ? Math.min(1, Math.max(0, value / top)) : 0;
  return lane.top + lane.height * (1 - share);
}

/**
 * The value at the head of the pull lane: far enough that the pull never leaves it, whatever `pullUp` is.
 *
 * @param {number} pullUp
 * @returns {number}
 */
export function pullScale(pullUp) {
  return Math.max(PULL_SPAN, (Number.isFinite(pullUp) ? pullUp : 1) * PULL_SPAN);
}

/**
 * The samples the window shows: those inside it, and the one before, which says what was so at its left edge.
 *
 * @param {Sample[]} samples in time order
 * @param {number} now
 * @param {number} [windowMs]
 * @returns {Sample[]}
 */
export function inWindow(samples, now, windowMs = WINDOW_MS) {
  const from = now - windowMs;
  let first = 0;
  while (first + 1 < samples.length && samples[first + 1].t <= from) first += 1;
  return samples.slice(first).filter((each) => each.t <= now);
}

/**
 * The moments the pose changed.
 *
 * @param {Sample[]} samples in time order
 * @returns {{t: number, to: "flat" | "depth"}[]}
 */
export function flips(samples) {
  /** @type {{t: number, to: "flat" | "depth"}[]} */
  const list = [];
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].depth !== samples[i - 1].depth) list.push({ t: samples[i].t, to: samples[i].depth ? "depth" : "flat" });
  }
  return list;
}

/**
 * The pose band: stretches of one pose, held or not, end to end. The last runs up to `now`.
 *
 * @param {Sample[]} samples in time order
 * @param {number} now
 * @returns {{from: number, to: number, depth: boolean, held: boolean}[]}
 */
export function bands(samples, now) {
  /** @type {{from: number, to: number, depth: boolean, held: boolean}[]} */
  const list = [];
  for (const each of samples) {
    const last = list[list.length - 1];
    if (last && last.depth === each.depth && last.held === each.held) continue;
    if (last) last.to = each.t;
    list.push({ from: each.t, to: now, depth: each.depth, held: each.held });
  }
  return list.filter((band) => band.to > band.from);
}

/**
 * The stretches in which something was on: someone speaking. An open stretch runs up to `now`.
 *
 * @param {Sample[]} samples in time order
 * @param {"user" | "agent"} key
 * @param {number} now
 * @returns {{from: number, to: number}[]}
 */
export function runs(samples, key, now) {
  /** @type {{from: number, to: number}[]} */
  const list = [];
  /** @type {number | null} */
  let since = null;
  for (const each of samples) {
    if (each[key] && since === null) since = each.t;
    if (!each[key] && since !== null) {
      list.push({ from: since, to: each.t });
      since = null;
    }
  }
  if (since !== null && now > since) list.push({ from: since, to: now });
  return list;
}

/**
 * When the worker's steps ran.
 *
 * @param {Sample[]} samples
 * @returns {number[]}
 */
export function steps(samples) {
  return samples.filter((each) => each.step).map((each) => each.t);
}

/**
 * The moments the time grid marks: every `every` milliseconds of the call that the window shows.
 *
 * @param {number} now
 * @param {number} every
 * @param {number} [windowMs]
 * @returns {number[]}
 */
export function gridTimes(now, every, windowMs = WINDOW_MS) {
  /** @type {number[]} */
  const list = [];
  const from = Math.max(0, now - windowMs);
  for (let t = Math.ceil(from / every) * every; t <= now; t += every) list.push(t);
  return list;
}

/**
 * Two labels' heights, moved apart when they would overlap: the upper one keeps its place when it can.
 *
 * @param {number} upper y of the label that sits higher
 * @param {number} lower y of the label that sits lower
 * @param {number} gap the least distance between them
 * @param {Lane} lane the labels stay inside it
 * @returns {[number, number]}
 */
export function apart(upper, lower, gap, lane) {
  if (lower - upper >= gap) return [upper, lower];
  const foot = lane.top + lane.height;
  const low = Math.min(foot, upper + gap);
  return [Math.min(upper, low - gap), low];
}

/**
 * A call's time as a person reads it: "0:49", or "0:49.3" with tenths.
 *
 * @param {number} ms
 * @param {boolean} [tenths]
 * @returns {string}
 */
export function clock(ms, tenths = false) {
  const whole = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const total = tenths ? Math.floor(whole / 100) / 10 : Math.floor(whole / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  const text = tenths ? seconds.toFixed(1) : String(seconds);
  return `${minutes}:${seconds < 10 ? "0" : ""}${text}`;
}

// --- Drawing -------------------------------------------------------------------

/** The tokens the chart draws with, by the name it uses for each. */
const INK = Object.freeze({
  text1: "--text-1",
  text2: "--text-2",
  text3: "--text-3",
  line1: "--line-1",
  line2: "--line-2",
  track: "--surface-3",
  ground: "--bg",
  depth: "--accent-strong",
  pull: "--accent",
  persona: "--violet",
  person: "--teal",
  work: "--gold",
  held: "--amber",
});

/** A hairline lands on whole device pixels when it is drawn through the middle of a CSS pixel. */
const crisp = (value) => Math.round(value) + 0.5;

/**
 * @param {CanvasRenderingContext2D} ctx scaled so that one unit is a CSS pixel
 * @param {object} view
 * @param {number} view.width
 * @param {number} view.height
 * @param {Sample[]} view.samples
 * @param {{pullUp: number, pullDown: number}} view.limits
 * @param {Record<keyof typeof INK, string>} view.ink
 * @param {string} view.family
 * @param {{user: string, agent: string}} view.names
 */
function draw(ctx, { width, height, samples, limits, ink, family, names }) {
  const at = lanes(width, height);
  const { plot } = at;
  const now = samples.length ? samples[samples.length - 1].t : 0;
  const shown = inWindow(samples, now);
  const x = (t) => timeToX(t, now, plot);
  const top = pullScale(limits.pullUp);
  const font = (weight) => `${weight} ${TYPE}px ${family}`;

  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = "round";
  ctx.lineCap = "butt";
  ctx.textBaseline = "middle";

  // The lanes' names.
  ctx.font = font(400);
  ctx.textAlign = "left";
  ctx.fillStyle = ink.text2;
  const name = (text, lane) => lane && ctx.fillText(text, 0, lane.top + lane.height / 2 + 0.5);
  name("Pose", at.pose);
  name("Pull", at.pull);
  name("Glance", at.glance);
  name(names.user, at.user);
  name(names.agent, at.agent);
  name("Work", at.work);

  // The pose lane's track, drawn even before a call so the chart has its shape.
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = ink.track;
  ctx.fillRect(plot.left, at.pose.top, plot.width, at.pose.height);
  ctx.globalAlpha = 1;

  // The time grid: a hairline every five seconds, named every ten.
  ctx.lineWidth = 1;
  ctx.strokeStyle = ink.line1;
  ctx.fillStyle = ink.text3;
  ctx.textAlign = "center";
  for (const t of gridTimes(now, 5000)) {
    const gx = x(t);
    if (gx < plot.left || gx > plot.right - 1) continue;
    ctx.beginPath();
    ctx.moveTo(crisp(gx), at.pose.top + at.pose.height + 2);
    ctx.lineTo(crisp(gx), at.foot);
    ctx.stroke();
    if (t % 10000 === 0 && gx > plot.left + 14 && gx < plot.right - 22) ctx.fillText(clock(t), gx, at.axis.top + at.axis.height / 2 + 1);
  }
  // Now, at the right edge.
  ctx.textAlign = "right";
  ctx.fillStyle = ink.text1;
  ctx.font = font(500);
  if (samples.length) ctx.fillText(clock(now), width, at.axis.top + at.axis.height / 2 + 1);
  ctx.font = font(400);

  // The pull's floor and its two thresholds.
  const floor = valueToY(0, at.pull, top);
  const upY = valueToY(limits.pullUp, at.pull, top);
  const downY = valueToY(limits.pullDown, at.pull, top);
  const rule = (y, colour) => {
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(plot.left, crisp(y));
    ctx.lineTo(plot.right, crisp(y));
    ctx.stroke();
  };
  rule(floor, ink.line1);
  if (at.glance) rule(at.glance.top + at.glance.height, ink.line1);
  rule(downY, ink.line2);
  rule(upY, ink.text3);
  const [upLabel, downLabel] = apart(upY, downY, TYPE + 1, at.pull);
  ctx.textAlign = "right";
  ctx.fillStyle = ink.text2;
  ctx.fillText(limits.pullUp.toFixed(2), width, upLabel + 0.5);
  ctx.fillText(limits.pullDown.toFixed(2), width, downLabel + 0.5);

  if (!shown.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = ink.text3;
    ctx.fillText("No call yet", plot.left + plot.width / 2, at.pull.top + at.pull.height / 2);
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, 0, plot.width, height);
  ctx.clip();

  // The pose band, with held work hatched over it. The hatch is pinned to the call's time, so it scrolls
  // with the band instead of shimmering under it.
  ctx.font = font(500);
  ctx.textAlign = "left";
  for (const band of bands(shown, now)) {
    const x0 = Math.max(plot.left, x(band.from));
    const x1 = Math.min(plot.right, x(band.to));
    if (x1 <= x0) continue;
    ctx.fillStyle = band.depth ? ink.depth : ink.track;
    ctx.fillRect(x0, at.pose.top, x1 - x0, at.pose.height);
    if (band.held) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, at.pose.top, x1 - x0, at.pose.height);
      ctx.clip();
      ctx.strokeStyle = ink.held;
      ctx.lineWidth = 1.5;
      const pitch = 6;
      const phase = ((x(0) % pitch) + pitch) % pitch;
      ctx.beginPath();
      for (let hx = Math.floor((x0 - at.pose.height) / pitch) * pitch + phase; hx < x1; hx += pitch) {
        ctx.moveTo(hx, at.pose.top + at.pose.height);
        ctx.lineTo(hx + at.pose.height, at.pose.top);
      }
      ctx.stroke();
      ctx.restore();
    }
    // The pose's name, where its stretch is long enough to hold it. A held stretch carries none: its hatch
    // would run through the word.
    if (!band.held && x1 - x0 >= 46) {
      ctx.fillStyle = band.depth ? ink.ground : ink.text2;
      ctx.fillText(band.depth ? "Depth" : "Flat", x0 + 6, at.pose.top + at.pose.height / 2 + 0.5);
    }
  }

  // The pull: a line over a faint fill.
  const trace = (lane, scale, pick, colour, weight) => {
    const foot = lane.top + lane.height;
    ctx.beginPath();
    shown.forEach((each, i) => {
      const px = x(each.t);
      const py = valueToY(pick(each), lane, scale);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = colour;
    ctx.lineWidth = weight;
    ctx.stroke();
    ctx.lineTo(x(shown[shown.length - 1].t), foot);
    ctx.lineTo(x(shown[0].t), foot);
    ctx.closePath();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  trace(at.pull, top, (each) => each.pull, ink.pull, 1.5);
  if (at.glance) trace(at.glance, 1, (each) => each.glance, ink.persona, 1);

  // Who is speaking, and the worker's steps.
  const marks = (lane, key, colour) => {
    if (!lane) return;
    ctx.fillStyle = colour;
    const bar = 6;
    for (const run of runs(shown, key, now)) {
      const x0 = Math.max(plot.left - bar, x(run.from));
      const x1 = Math.min(plot.right, x(run.to));
      if (x1 <= x0) continue;
      const y0 = lane.top + (lane.height - bar) / 2;
      const length = Math.max(2, x1 - x0);
      ctx.beginPath();
      // Older browsers have no rounded rectangle on a canvas: the mark is then square-ended.
      if (typeof ctx.roundRect === "function") ctx.roundRect(x0, y0, length, bar, bar / 2);
      else ctx.rect(x0, y0, length, bar);
      ctx.fill();
    }
  };
  marks(at.user, "user", ink.person);
  marks(at.agent, "agent", ink.persona);
  if (at.work) {
    ctx.fillStyle = ink.work;
    for (const t of steps(shown)) ctx.fillRect(Math.round(x(t)) - 1, at.work.top + 3, 2, at.work.height - 6);
  }

  // A change of pose, through every lane.
  ctx.strokeStyle = ink.text2;
  ctx.lineWidth = 1;
  for (const flip of flips(shown)) {
    const fx = x(flip.t);
    if (fx < plot.left) continue;
    ctx.beginPath();
    ctx.moveTo(crisp(fx), at.pose.top);
    ctx.lineTo(crisp(fx), at.foot);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * @typedef {object} Chart
 * @property {(frame: LabFrame) => void} push the model after one more signal
 * @property {() => void} clear a new call: nothing is kept
 * @property {(limits: {pullUp: number, pullDown: number}) => void} limits the two thresholds drawn across the pull
 * @property {(shown: boolean) => void} show whether anyone can see the chart: hidden, it keeps samples and draws nothing
 * @property {() => void} destroy
 */

/**
 * @param {HTMLCanvasElement} canvas sized by its stylesheet; the chart draws at the device's pixel ratio
 * @param {object} [options]
 * @param {{user: string, agent: string}} [options.names] what the two speakers' rows are called
 * @returns {Chart}
 */
export function createChart(canvas, { names = { user: "You", agent: "She" } } = {}) {
  /** @type {Sample[]} */
  const samples = [];
  let limits = { pullUp: 1, pullDown: 0.35 };
  let shown = false;
  let frame = 0;

  function paint() {
    frame = 0;
    if (!shown) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // The colours are read when drawing, so the chart follows the scheme the page is in.
    const style = getComputedStyle(canvas);
    const ink = /** @type {Record<keyof typeof INK, string>} */ ({});
    for (const [key, token] of Object.entries(INK)) ink[key] = style.getPropertyValue(token).trim() || style.color;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(ctx, { width, height, samples, limits, ink, family: style.fontFamily, names });
  }

  /** At most one draw a frame, however many samples arrive in it. */
  function ask() {
    if (!shown || frame) return;
    frame = window.requestAnimationFrame(paint);
  }

  const resized = typeof ResizeObserver === "function" ? new ResizeObserver(ask) : null;
  resized?.observe(canvas);
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", ask);

  return {
    push(next) {
      keep(samples, sample(next));
      ask();
    },
    clear() {
      samples.length = 0;
      ask();
    },
    limits(next) {
      if (next.pullUp === limits.pullUp && next.pullDown === limits.pullDown) return;
      limits = { pullUp: next.pullUp, pullDown: next.pullDown };
      ask();
    },
    show(on) {
      shown = Boolean(on);
      if (shown) ask();
      else if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    },
    destroy() {
      shown = false;
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      resized?.disconnect();
      scheme.removeEventListener("change", ask);
    },
  };
}
