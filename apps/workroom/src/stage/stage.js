/**
 * The stage: the persona's panel and the canvas, standing in a room.
 *
 * It has two poses. Flat, both panels lie on the screen like windows. In
 * depth, they fold back around the seam between them and face each other a
 * little, and the floor mirrors them. `turn` moves between the two on a
 * spring, and `glance` turns the persona's panel alone part of the way back
 * toward the person without leaving depth.
 *
 * The stage only draws. It writes two numbers, `--depth` and `--glance`, on
 * each panel, and `stage.css` places the panel from them. Which pose to be
 * in is decided elsewhere.
 */
import { arrived, step } from "./spring.js";

/**
 * How the motions feel. The turn to the work is unhurried. The turn back is quicker: the person asked for
 * her attention and is waiting. Neither passes its mark by more than the eye can see: a panel this wide
 * that bounces reads as a wobble. A glance is a quick look, and small enough to take a trace of spring.
 */
export const FEEL = Object.freeze({
  toDepth: Object.freeze({ response: 0.62, damping: 0.9 }),
  toFlat: Object.freeze({ response: 0.46, damping: 0.9 }),
  glance: Object.freeze({ response: 0.36, damping: 0.82 }),
});

/** A frame longer than this is stepped as this long, so a tab that was hidden resumes moving, not arrived. */
const LONGEST_FRAME = 0.05;

/**
 * @typedef {"flat" | "depth"} Pose
 */

/**
 * @typedef {object} StageReading
 * @property {Pose} pose the pose the stage is turning toward, or resting in
 * @property {number} depth 0 flat, 1 full depth, as drawn now
 * @property {number} glance 0 to 1, as drawn now
 * @property {boolean} moving
 */

/**
 * @typedef {object} Stage
 * @property {(pose: Pose) => void} turn turn toward a pose; mid-flight, the motion bends toward it
 * @property {(amount: number) => void} glance how far the persona's panel looks back at the person, 0 to 1;
 *   nothing while motion is skipped, where her panel stays turned to the work
 * @property {() => StageReading} read
 * @property {() => void} destroy
 */

/**
 * @param {HTMLElement} root the stage's element. Its children are the panels: each carries `--depth` and
 *   `--glance`. The element itself carries `data-pose`, `data-moving` and `data-rest`, and is where
 *   `stage-rest` is heard when the stage comes to rest in a new pose.
 * @param {object} [options]
 * @param {() => boolean} [options.still] true when motion should be skipped: the person asked for less of
 *   it, or the page is hidden, where frames do not come and a motion would wait for the page to be shown
 * @param {(fn: (ms: number) => void) => number} [options.requestFrame]
 * @param {(id: number) => void} [options.cancelFrame]
 * @returns {Stage}
 */
export function createStage(root, options = {}) {
  const {
    still = () => document.visibilityState === "hidden" || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    requestFrame = (fn) => window.requestAnimationFrame(fn),
    cancelFrame = (id) => window.cancelAnimationFrame(id),
  } = options;

  // The numbers go on the panels and not on the stage: a custom property is inherited, so one written on the
  // stage would restyle everything that stands in the panels, on every frame.
  const panels = Array.from(root.children);
  /** @type {Pose} */
  let pose = "flat";
  /** The pose the stage last came to rest in. */
  let rested = pose;
  let depth = { x: 0, v: 0 };
  let glance = { x: 0, v: 0 };
  const aim = { depth: 0, glance: 0 };
  let frame = 0;
  let last = 0;
  /** The numbers as they stand on the panels: a frame writes only the ones that moved. */
  const written = { "--depth": "", "--glance": "" };

  function write(name, value) {
    if (written[name] === value) return;
    written[name] = value;
    for (const panel of panels) panel.style.setProperty(name, value);
  }

  /** The stage's own attributes change when a motion starts and when it ends, never with a frame. */
  function mark(name, value) {
    if (root.dataset[name] !== value) root.dataset[name] = value;
  }

  function draw(moving) {
    write("--depth", depth.x.toFixed(4));
    write("--glance", glance.x.toFixed(4));
    mark("pose", pose);
    mark("moving", String(moving));
    // At rest in flat the panels drop their 3D transform altogether, so text is drawn as sharp as any page's.
    mark("rest", moving ? "" : pose);
  }

  function settle() {
    depth = { x: aim.depth, v: 0 };
    glance = { x: aim.glance, v: 0 };
    frame = 0;
    draw(false);
    // A glance comes and goes within a pose. Only a new pose is news.
    if (pose === rested) return;
    rested = pose;
    root.dispatchEvent(new CustomEvent("stage-rest", { detail: { pose } }));
  }

  function tick(ms) {
    const dt = Math.min((ms - last) / 1000, LONGEST_FRAME);
    last = ms;
    depth = step(depth, aim.depth, dt, aim.depth === 1 ? FEEL.toDepth : FEEL.toFlat);
    glance = step(glance, aim.glance, dt, FEEL.glance);
    if (arrived(depth, aim.depth) && arrived(glance, aim.glance)) return settle();
    draw(true);
    frame = requestFrame(tick);
  }

  function move() {
    if (still()) {
      if (frame) cancelFrame(frame);
      return settle();
    }
    if (frame) return;
    draw(true);
    frame = requestFrame((ms) => {
      last = ms;
      frame = requestFrame(tick);
    });
  }

  // A page hidden mid-motion gets no more frames: finish the motion, so the pose is right when it is shown again.
  const onHide = () => {
    if (frame && still()) {
      cancelFrame(frame);
      settle();
    }
  };
  document.addEventListener("visibilitychange", onHide);

  draw(false);

  return {
    turn(next) {
      if (next !== "flat" && next !== "depth") throw new TypeError(`the stage has no pose "${next}"`);
      if (next === pose && !frame) return;
      // As the stage folds back she is still facing the person, and turns to the work last. That look is put
      // on only while the stage lies flat to the eye, where it cannot be seen: partway back to flat her panel
      // is still turned, and it goes on from where it is.
      if (next === "depth" && pose === "flat" && !still() && arrived(depth, 0, { slow: Infinity })) glance = { x: 1, v: 0 };
      pose = next;
      aim.depth = next === "depth" ? 1 : 0;
      // A glance belongs to depth: flat, the persona already faces the person.
      if (next === "flat") aim.glance = 0;
      move();
    },
    glance(amount) {
      const asked = pose === "depth" ? Math.min(1, Math.max(0, Number(amount) || 0)) : 0;
      // A glance is travel and nothing else, so there is none while motion is skipped.
      const next = asked > 0 && still() ? 0 : asked;
      if (next === aim.glance) return;
      aim.glance = next;
      move();
    },
    read() {
      return { pose, depth: depth.x, glance: glance.x, moving: frame !== 0 };
    },
    destroy() {
      document.removeEventListener("visibilitychange", onHide);
      if (frame) cancelFrame(frame);
      frame = 0;
    },
  };
}
