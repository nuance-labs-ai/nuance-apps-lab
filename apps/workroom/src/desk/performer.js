/**
 * The canvas's one queue. A tool call's change is already made when it gets
 * here; the performer plays it out so the work reads as the persona doing it.
 * Calls land in arrival order and one beat plays at a time: her cursor glides
 * to the call's first place, then each beat's op is applied to what the
 * canvas shows and the view is told. The clock is passed in. No DOM.
 */

/** @typedef {import("../instruments/contract.js").InstrumentId} InstrumentId */
/** @typedef {import("../instruments/contract.js").Beat} Beat */
/** @typedef {import("../instruments/contract.js").Op} Op */
/** @typedef {import("../instruments/contract.js").Ref} Ref */
/** @typedef {import("./contract.js").Activity} Activity */

/**
 * One call's share of the queue.
 * @typedef {object} Part
 * @property {InstrumentId} instrument
 * @property {string} task
 * @property {string} call the call's id
 * @property {boolean} look true when the beats only move her cursor: their ops are not applied
 * @property {string} [restore] the instrument's whole state as text, set when the part's first beat plays
 * @property {boolean} [bring] the instrument comes to the front even if the person chose another while she worked
 * @property {boolean} [ring] the place is ringed for the person when the beat plays
 * @property {string} [note] the words beside the ring
 */

/**
 * What the performer plays on. The desk supplies it.
 * @typedef {object} Stage
 * @property {(part: Part, op: Op) => void} apply a beat's op, on what the canvas shows
 * @property {(part: Part, text: string) => void} restore what the canvas shows, set whole
 * @property {(part: Part, ref: Ref, ms: number) => void} aim her cursor sets out for a call's first place, taking `ms`
 * @property {(part: Part, beat: Beat | null, ms: number) => void} perform a beat began, or (`null`) she let go
 * @property {(part: Part, ref: Ref) => number} [reach] how far her cursor has to go to a place: 0 beside it, 1 across the canvas
 */

/** How long things take on screen, in milliseconds. One object, to tune by hand. */
export const BUDGET = Object.freeze({
  /** Her cursor's way to the first place of a call: the shortest and the longest. */
  glide: Object.freeze([250, 400]),
  /** One beat of an act, before the call's bounds are kept. */
  beat: 110,
  /** A call on screen, glide and act together: the least and the most. */
  call: Object.freeze([600, 1500]),
  /** No call is on screen longer than this. */
  ceiling: 2000,
  /** Every call of one step, together. */
  step: 3000,
  /** Calls of one task that arrive within this of each other are one step. */
  gap: 250,
  /** With more beats than this waiting from later steps, four times the speed; with any, twice. */
  backlog: 12,
  /** What is left of a task plays out within this once its answer is ready. */
  finish: 800,
  /** A read, an undo, a place shown. */
  look: 400,
  /** Each change, when motion is reduced. */
  still: 150,
  /** Beats shorter than this share one wait. */
  frame: 16,
  /**
   * The least a line drawn along its length (beats of kind "trace") is given, whatever presses but a task's
   * end: her rest on the line she has just drawn before she is sent on, her way to where a line begins, and
   * each part of a line. Where a thing's own time is less, its own time is its least.
   */
  line: Object.freeze({ rest: 130, way: 250, part: 16 }),
});

/**
 * How long a call with this many beats is on screen, glide and act together, in milliseconds. Nothing for a
 * call with nothing to play.
 *
 * @param {number} count how many beats the call brings
 * @param {number} [most] the longest it may take, when it is one of several that come one at a time and share
 *   a budget. It may then take less than a call's least, down to what one change takes when motion is reduced
 * @param {typeof BUDGET} [budget]
 */
export function sized(count, most, budget = BUDGET) {
  if (!count) return 0;
  const glide = (budget.glide[0] + budget.glide[1]) / 2;
  const own = Math.min(budget.ceiling, budget.call[1], Math.max(budget.call[0], glide + count * budget.beat));
  return most === undefined ? own : Math.min(own, Math.max(budget.still, most));
}

/** A beat's weight as a share of its call's time: nothing for what is no number. */
const share = (weight) => Math.max(0, Number(weight) || 0);

/**
 * How a call's time on screen is shared out: her cursor's glide to its first place, then each beat by its
 * weight. With each, the least it keeps when the call is pressed: nothing, but for her rest after a line
 * (`after`), her way to where a line begins and each part of a line.
 *
 * @param {readonly {kind: string, weight: number}[]} beats
 * @param {{act?: number, most?: number, after?: boolean}} how `act` and `most` as `enqueue` takes them
 * @param {typeof BUDGET} budget
 * @returns {{pace: number, line: boolean, glide: {nominal: number, least: number}, each: {nominal: number, least: number}[]}}
 */
function shared(beats, { act, most, after = false }, budget) {
  const glide = (budget.glide[0] + budget.glide[1]) / 2;
  const whole = sized(beats.length, most, budget);
  // A call that may take less than its own time is played faster all through, her cursor's way included.
  const pace = act === undefined ? whole / sized(beats.length, undefined, budget) : 1;
  const acting = act === undefined ? whole - glide * pace : act;
  const weight = beats.reduce((sum, beat) => sum + share(beat.weight), 0);
  const line = beats.some((beat) => beat.kind === "trace");
  return {
    pace,
    line,
    // Whatever follows a line finds her on its end: she rests there until the line's last frame has been seen.
    glide: { nominal: glide * pace, least: after ? budget.line.rest : 0 },
    each: beats.map((beat) => {
      const nominal = weight > 0 ? (acting * share(beat.weight)) / weight : acting / beats.length;
      // Her way to where a line begins and each part of the line: their least, or their own time at the
      // call's own pace where that is less.
      const least = !line ? 0 : beat.kind === "aim" ? budget.line.way : beat.kind === "trace" ? budget.line.part : 0;
      return { nominal, least: Math.min(least, nominal / pace) };
    }),
  };
}

/**
 * How long a call made in its turn is on screen when nothing but its own limit presses it, in milliseconds:
 * `sized`, and what a line's least adds to it.
 *
 * @param {number} count how many beats the call brings
 * @param {number} [most] the longest it may take, as `sized` takes it
 * @param {{line?: readonly {kind: string, weight: number}[] | null, after?: boolean}} [how] `line`: the call's
 *   beats, each by its kind and weight, when one of them is a part of a line; `after`: the call is made after
 *   a line, and she rests on that line's end first
 * @param {typeof BUDGET} [budget]
 */
export function lasting(count, most, { line = null, after = false } = {}, budget = BUDGET) {
  if (!line && !after) return sized(count, most, budget);
  const plan = shared(line ?? Array.from({ length: count }, () => ({ kind: "", weight: 1 })), { most, after }, budget);
  return Math.max(plan.glide.nominal, plan.glide.least) + plan.each.reduce((sum, item) => sum + Math.max(item.nominal, item.least), 0);
}

/**
 * @param {object} parts
 * @param {{now: () => number, wait: (ms: number) => Promise<void>}} parts.clock
 * @param {Stage} parts.stage
 * @param {() => boolean} [parts.still] true when motion should be skipped
 * @param {typeof BUDGET} [parts.budget]
 * @param {() => boolean} [parts.more] true while more of the work she is at is known to be coming, though none
 *   of it is queued yet: she keeps her place when the queue runs empty, until `rest()` says nothing is coming
 */
export function createPerformer({ clock, stage, still = () => false, budget = BUDGET, more = () => false }) {
  /**
   * What is waiting, in the order it will play. A part's glide (`beat: null`) is followed by its beats.
   * `least` is the time an item keeps when its step or a backlog presses: nothing, but for a line.
   * @type {{part: Part & {step: number, left: number, begun: boolean, pace: number, finished: () => void}, beat: Beat | null, nominal: number, least: number}[]}
   */
  const queue = [];
  /** The item on screen now, and the time it still has. @type {{item: typeof queue[number], left: number, until: number} | null} */
  let current = null;
  let held = false;
  /** Raised whenever the plan changes, so a wait armed under the old plan wakes to nothing. */
  let plan = 0;
  /** A task ended: everything up to `last` shares what is `left`. @type {{last: typeof queue[number], left: number} | null} */
  let rush = null;
  /** The part played most recently, until she lets go. @type {Part | null} */
  let last = null;
  /** True while the last beat queued draws a line: what is queued next finds her on that line's end. */
  let lining = false;
  let step = { n: 0, task: "", at: -Infinity };
  let spent = { step: -1, ms: 0 };
  /** Kept when everything queued so far has played. */
  let tail = Promise.resolve();
  /** @type {Set<(activity: Activity) => void>} */
  const listeners = new Set();

  const emit = (activity) => {
    for (const listener of [...listeners]) listener(activity);
  };
  const waiting = () => queue.reduce((count, item) => count + (item.beat ? 1 : 0), 0);

  function end(item) {
    item.part.left -= 1;
    if (item.part.left === 0) item.part.finished();
  }

  function apply(part, beat) {
    if (part.restore !== undefined && !part.begun) stage.restore(part, part.restore);
    part.begun = true;
    if (!part.look) stage.apply(part, beat.op);
  }

  /**
   * How long an item is on screen: its own time, less when its step, a backlog or a task's end presses, and
   * never less than `least` for the first two of those.
   */
  function time(item, own, least = 0) {
    const { part } = item;
    if (spent.step !== part.step) spent = { step: part.step, ms: 0 };
    let ahead = 0;
    let later = 0;
    let through = -1;
    queue.forEach((other, index) => {
      if (other.part.step === part.step) ahead += other.nominal;
      else if (other.beat) later += 1;
      if (rush && other === rush.last) through = index;
    });
    let ms = own;
    const room = Math.max(0, budget.step - spent.ms);
    if (ms + ahead > room) ms = (ms * room) / (ms + ahead);
    ms /= later > budget.backlog ? 4 : later > 0 ? 2 : 1;
    // A line keeps its least however its step or a backlog presses. What that adds is spent beside the
    // step's budget, so the step's other calls take what they would have taken.
    const pressed = ms;
    ms = Math.max(ms, least);
    if (rush && item !== rush.last && through < 0) rush = null;
    if (rush) {
      ms = Math.min(ms, rush.left / (item === rush.last ? 1 : through + 2));
      rush.left -= ms;
      if (item === rush.last) rush = null;
    }
    spent.ms += Math.min(ms, pressed);
    return ms;
  }

  /** Puts an item on screen and answers how long it stays. */
  function begin(item) {
    const { part, beat } = item;
    const calm = still();
    last = part;
    if (!beat) {
      const first = queue.length && queue[0].part === part ? queue[0].beat : null;
      const [near, far] = budget.glide;
      const reach = first && stage.reach ? Math.min(1, Math.max(0, stage.reach(part, first.ref))) : 0.5;
      const ms = calm ? 0 : time(item, Math.max((near + (far - near) * reach) * part.pace, item.least), item.least);
      if (first) stage.aim(part, first.ref, ms);
      emit({
        instrument: part.instrument,
        by: "persona",
        task: part.task,
        phase: "start",
        ...(first ? { ref: first.ref, label: first.label } : {}),
        ms,
        queued: waiting(),
      });
      return ms;
    }
    let told = beat;
    apply(part, beat);
    if (calm) {
      // No typing: the rest of the call's change appears with it.
      while (queue.length && queue[0].part === part) {
        const more = queue.shift();
        apply(part, more.beat);
        told = more.beat;
        end(more);
      }
    }
    // With motion reduced nothing is drawn along its length: a line has no least.
    const ms = calm ? time(item, budget.still) : time(item, item.nominal, item.least);
    stage.perform(part, told, ms);
    emit({ instrument: part.instrument, by: "persona", task: part.task, phase: "beat", ref: told.ref, kind: told.kind, label: told.label, ms, queued: waiting() });
    return ms;
  }

  function letGo() {
    lining = false;
    if (!last) return;
    const part = last;
    last = null;
    stage.perform(part, null, 0);
    emit({ instrument: part.instrument, by: "persona", task: part.task, phase: "end", ms: 0, queued: 0 });
  }

  function arm() {
    const mine = (plan += 1);
    current.until = clock.now() + current.left;
    clock.wait(current.left).then(() => {
      if (mine !== plan || !current) return;
      const { item } = current;
      current = null;
      end(item);
      next();
    });
  }

  function next() {
    if (held || current) return;
    let owed = 0;
    while (queue.length) {
      const item = queue.shift();
      owed += begin(item);
      if (owed >= budget.frame) {
        current = { item, left: owed, until: 0 };
        arm();
        return;
      }
      end(item);
    }
    // With more of this work known to be coming she keeps her place: she lets go when told to rest.
    if (!more()) letGo();
  }

  return {
    /**
     * Queues one call's beats. Answers a promise kept when the last of them has played, and so has everything
     * queued before them.
     *
     * @param {Part & {beats: Beat[], act?: number, most?: number}} entry `act` is the time for the beats together,
     *   when the call's size should not decide it; `most` is the longest the call may be on screen, when it is
     *   one of several that come one at a time and share a budget (never less than the least a call takes)
     * @returns {Promise<void>}
     */
    enqueue({ beats, act, most, ...about }) {
      const now = clock.now();
      // A call that comes with its own limit is paced by whoever sent it: it is a step by itself here.
      if (most !== undefined || about.task !== step.task || now - step.at > budget.gap) step = { n: step.n + 1, task: about.task, at: now };
      else step.at = now;
      // A call with nothing to play has had its turn when what stands before it has played.
      if (!beats.length) return tail;
      /** @type {() => void} */
      let finished = () => {};
      const played = new Promise((resolve) => (finished = () => resolve()));
      tail = played;
      const plan = shared(beats, { act, most, after: lining }, budget);
      const part = { ...about, step: step.n, left: beats.length + 1, begun: false, pace: plan.pace, finished };
      queue.push({ part, beat: null, ...plan.glide });
      beats.forEach((beat, at) => queue.push({ part, beat, ...plan.each[at] }));
      lining = plan.line;
      next();
      return played;
    },

    /** The performance freezes where it is: the beat on screen keeps the time it had left. */
    hold() {
      if (held) return;
      held = true;
      if (!current) return;
      plan += 1;
      current.left = Math.max(0, current.until - clock.now());
    },

    /** The performance goes on from where it froze. */
    release() {
      if (!held) return;
      held = false;
      if (current) arm();
      else next();
    },

    held: () => held,

    /**
     * A task ended: everything up to its last beat plays out within the budget's `finish`.
     *
     * @param {string} task
     */
    finish(task) {
      let ends = current && current.item.part.task === task ? current.item : null;
      let at = -1;
      queue.forEach((item, index) => {
        if (item.part.task !== task) return;
        ends = item;
        at = index;
      });
      if (!ends) return;
      const before = rush ? queue.indexOf(rush.last) : -1;
      rush = { last: rush && before > at ? rush.last : ends, left: budget.finish };
      if (!current) return;
      const left = held ? current.left : Math.max(0, current.until - clock.now());
      const cut = Math.min(left, rush.left / (queue.indexOf(rush.last) + 2));
      rush.left -= cut;
      if (current.item === rush.last) rush = null;
      if (cut >= left) return;
      current.left = cut;
      if (!held) arm();
    },

    /**
     * Plays out at once everything waiting, or with `task` everything up to that task's last beat, so the
     * order of changes is kept. Nothing is forgotten.
     *
     * @param {string} [task]
     */
    flush(task) {
      let count = queue.length;
      if (task !== undefined) {
        count = 0;
        queue.forEach((item, index) => {
          if (item.part.task === task) count = index + 1;
        });
        if (!count && !(current && current.item.part.task === task)) return;
      }
      if (current) {
        plan += 1;
        const { item } = current;
        current = null;
        end(item);
      }
      for (const item of queue.splice(0, count)) {
        if (item.beat) apply(item.part, item.beat);
        last = item.part;
        end(item);
      }
      if (rush && !queue.includes(rush.last)) rush = null;
      if (queue.length) {
        if (!held) next();
      } else if (!more()) letGo();
    },

    /** Nothing more is coming for now: she lets go, unless something is on screen or waiting. */
    rest() {
      if (!current && !queue.length) letGo();
    },

    /** Beats still waiting. */
    queued: waiting,

    /** True while the last beat queued is a part of a line: whatever is queued next finds her on that line's end. */
    lining: () => lining,

    /**
     * How long what is on screen and what waits would take to play at its own pace, in milliseconds: each
     * step's calls within the step's budget.
     */
    ahead() {
      let total = current ? (held ? current.left : Math.max(0, current.until - clock.now())) : 0;
      const steps = new Map();
      for (const item of queue) {
        steps.set(item.part.step, (steps.get(item.part.step) ?? 0) + item.nominal);
        // What a line's least adds is spent beside its step's budget.
        total += Math.max(0, item.least - item.nominal);
      }
      for (const ms of steps.values()) total += Math.min(ms, budget.step);
      return Math.round(total);
    },

    /** True while a beat is on screen or any is waiting. */
    busy: () => current !== null || queue.length > 0,

    /**
     * @param {"activity"} type
     * @param {(activity: Activity) => void} listener
     * @returns {() => void} stops listening
     */
    on(type, listener) {
      if (type !== "activity") return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
