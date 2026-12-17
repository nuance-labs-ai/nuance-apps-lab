/**
 * Replays a call through the attention model and keeps what it decided at
 * each moment, and grades that against what a timeline says the stage should
 * have done. The tests and the lab both read calls this way.
 */
import { initial, meters, read, reduce } from "./director.js";

/** @typedef {import("../signals/signals.js").Signal} Signal */
/** @typedef {import("./thresholds.js").Settings} Settings */
/** @typedef {import("./director.js").Pose} Pose */

/**
 * @typedef {object} Frame the model at one moment
 * @property {number} t
 * @property {Pose} pose
 * @property {number} glance
 * @property {"idle" | "running" | "held"} work
 * @property {"weighing" | "stop" | "bid" | "talk" | "hands" | null} held
 * @property {boolean} nudge
 * @property {string[]} drop
 * @property {string} why
 * @property {ReturnType<typeof meters>} meters
 */

/**
 * @typedef {object} Flip a change of pose
 * @property {number} t
 * @property {Pose} to
 * @property {string} why
 */

/**
 * @typedef {object} Trace
 * @property {Frame[]} frames one for every signal and every tick, in time order
 * @property {Flip[]} flips
 * @property {number} end
 */

/**
 * @typedef {object} Scenario a timeline, and what the stage should do through it
 * @property {string} id
 * @property {string} title
 * @property {string} why what it tests
 * @property {number} end its length in milliseconds
 * @property {number} max_flips the most changes of pose that would still feel right
 * @property {Signal[]} signals
 * @property {{from: number, to: number, pose: Pose, note?: string}[]} expect spans in which the stage must hold a pose
 */

/**
 * @param {Signal[]} signals in time order
 * @param {Settings} settings
 * @param {{end?: number, tickMs?: number}} [options]
 * @returns {Trace}
 */
export function replay(signals, settings, { end, tickMs = 100 } = {}) {
  const last = signals.length ? signals[signals.length - 1].t : 0;
  const until = end ?? last + 5000;
  /** @type {Frame[]} */
  const frames = [];
  /** @type {Flip[]} */
  const flips = [];
  let state = initial();
  let pose = state.pose;
  let next = 0;

  const feed = (signal) => {
    state = reduce(state, signal, settings);
    const reading = read(state);
    frames.push({ t: signal.t, pose: reading.pose, glance: reading.glance, work: reading.work, held: reading.held, nudge: reading.nudge, drop: reading.drop, why: reading.why, meters: meters(state) });
    if (reading.pose !== pose) {
      pose = reading.pose;
      flips.push({ t: signal.t, to: pose, why: reading.why });
    }
  };

  for (let t = 0; t <= until; t += tickMs) {
    // What happened before this tick is heard first, then the tick.
    while (next < signals.length && signals[next].t <= t) {
      feed(signals[next]);
      next += 1;
    }
    feed({ t, type: "tick" });
  }
  return { frames, flips, end: until };
}

/**
 * @typedef {object} Miss a stretch in which the stage was in the wrong pose
 * @property {number} from
 * @property {number} to
 * @property {Pose} wanted
 * @property {string} [note] the timeline's note on the span
 */

/**
 * @typedef {object} Grade
 * @property {boolean} ok no miss, and no more flips than the timeline allows
 * @property {Miss[]} misses
 * @property {number} missMs the misses' total length
 * @property {number} flips
 * @property {number} maxFlips
 */

/**
 * @param {Trace} trace
 * @param {Scenario} scenario
 * @returns {Grade}
 */
export function grade(trace, scenario) {
  /** @type {Miss[]} */
  const misses = [];
  for (const span of scenario.expect) {
    /** @type {number | null} */
    let wrongSince = null;
    let pose = "flat";
    for (const frame of trace.frames) {
      if (frame.t > span.to) break;
      pose = frame.pose;
      if (frame.t < span.from) continue;
      if (pose !== span.pose && wrongSince === null) wrongSince = frame.t;
      if (pose === span.pose && wrongSince !== null) {
        misses.push({ from: wrongSince, to: frame.t, wanted: span.pose, note: span.note });
        wrongSince = null;
      }
    }
    // A change of pose at the very end of a span is not time spent in the wrong one.
    if (wrongSince !== null && span.to > wrongSince) misses.push({ from: wrongSince, to: span.to, wanted: span.pose, note: span.note });
  }
  const missMs = misses.reduce((sum, miss) => sum + (miss.to - miss.from), 0);
  return {
    ok: misses.length === 0 && trace.flips.length <= scenario.max_flips,
    misses,
    missMs,
    flips: trace.flips.length,
    maxFlips: scenario.max_flips,
  };
}
