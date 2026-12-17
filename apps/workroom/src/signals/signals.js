/**
 * The signals: what the page is told about a call, in one vocabulary.
 *
 * A live session and a scripted one both speak it, so whatever decides or
 * draws from a call (the attention model, the lab, the tests) is written
 * once. Every signal carries `t`, milliseconds since the call started.
 */

/** @typedef {"sheet" | "slides" | "board" | "code"} InstrumentId */

/**
 * @typedef {object} CallStart
 * @property {number} t
 * @property {"call.start"} type
 * @property {boolean} [paced] the call's canvas work is answered as it is drawn (a live call): a task lasts as
 *   long as the work the person sees, and each `work.step` that changes the canvas says how much lies ahead
 *
 * @typedef {object} CallEnd
 * @property {number} t
 * @property {"call.end"} type
 *
 * @typedef {object} UserVoiceStart the person's microphone crossed the speech gate
 * @property {number} t
 * @property {"user.voice.start"} type
 *
 * @typedef {object} UserVoiceEnd the microphone has been quiet for the gate's hang time
 * @property {number} t
 * @property {"user.voice.end"} type
 *
 * @typedef {object} UserWords the recognized words so far in the person's turn, cumulative
 * @property {number} t
 * @property {"user.words"} type
 * @property {string} text
 *
 * @typedef {object} UserTurn the person's settled turn, as the persona's reply read it
 * @property {number} t
 * @property {"user.turn"} type
 * @property {string} text
 *
 * @typedef {object} AgentVoiceStart the persona's reply audio starts
 * @property {number} t
 * @property {"agent.voice.start"} type
 *
 * @typedef {object} AgentWords the persona's words as she says them, a piece at a time
 * @property {number} t
 * @property {"agent.words"} type
 * @property {string} text
 *
 * @typedef {object} AgentVoiceEnd the persona's reply audio ended
 * @property {number} t
 * @property {"agent.voice.end"} type
 * @property {"completed" | "interrupted" | "revised"} reason
 * @property {string} [work] the task whose answer this reply said
 *
 * @typedef {object} WorkStart the persona handed a task off
 * @property {number} t
 * @property {"work.start"} type
 * @property {string} id
 *
 * @typedef {object} WorkStep one tool call ran on an instrument
 * @property {number} t
 * @property {"work.step"} type
 * @property {string} id
 * @property {InstrumentId} instrument
 * @property {string} tool
 * @property {number} [ahead] in a paced call: how long the drawing still to come on the canvas would take,
 *   this call's among it, in milliseconds
 *
 * @typedef {object} WorkAhead in a paced call: more of the work has arrived than has been made
 * @property {number} t
 * @property {"work.ahead"} type
 * @property {string} id
 * @property {number} ahead how long the drawing still to come on the canvas would take, in milliseconds
 *
 * @typedef {object} WorkWait a tool call arrived while the work is held, and waits
 * @property {number} t
 * @property {"work.wait"} type
 * @property {string} id
 * @property {string} tool
 *
 * @typedef {object} WorkNote progress text from the worker beside its calls
 * @property {number} t
 * @property {"work.note"} type
 * @property {string} id
 * @property {string} text
 *
 * @typedef {object} WorkEnd the task ended: its answer is ready, or it failed
 * @property {number} t
 * @property {"work.end"} type
 * @property {string} id
 * @property {boolean} ok
 *
 * @typedef {object} Hands the person's own hands on the page: a press or a key, and where
 * @property {number} t
 * @property {"hands"} type
 * @property {"canvas" | "persona" | "chrome"} where
 * @property {"pointer" | "key"} kind
 *
 * @typedef {object} Tick time passing, so that what waits on a clock can act
 * @property {number} t
 * @property {"tick"} type
 *
 * @typedef {CallStart | CallEnd | UserVoiceStart | UserVoiceEnd | UserWords | UserTurn | AgentVoiceStart
 *   | AgentWords | AgentVoiceEnd | WorkStart | WorkStep | WorkAhead | WorkWait | WorkNote | WorkEnd | Hands | Tick} Signal
 */

/** What each type of signal must carry beside `t` and `type`, and what each field may be. */
const SHAPES = Object.freeze({
  "call.start": {},
  "call.end": {},
  "user.voice.start": {},
  "user.voice.end": {},
  "user.words": { text: "string" },
  "user.turn": { text: "string" },
  "agent.voice.start": {},
  "agent.words": { text: "string" },
  "agent.voice.end": { reason: ["completed", "interrupted", "revised"] },
  "work.start": { id: "string" },
  "work.step": { id: "string", instrument: ["sheet", "slides", "board", "code"], tool: "string" },
  "work.ahead": { id: "string", ahead: "number" },
  "work.wait": { id: "string", tool: "string" },
  "work.note": { id: "string", text: "string" },
  "work.end": { id: "string", ok: "boolean" },
  hands: { where: ["canvas", "persona", "chrome"], kind: ["pointer", "key"] },
  tick: {},
});

export const SIGNAL_TYPES = Object.freeze(Object.keys(SHAPES));

/**
 * What is wrong with a value as a signal, in words, or `null` when nothing is.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function fault(value) {
  if (!value || typeof value !== "object") return "a signal is an object";
  const signal = /** @type {Record<string, unknown>} */ (value);
  if (typeof signal.t !== "number" || !Number.isFinite(signal.t) || signal.t < 0) return "t is a time in milliseconds, 0 or later";
  // Only the types written above: "constructor" and the like are not signals.
  const known = typeof signal.type === "string" && Object.prototype.hasOwnProperty.call(SHAPES, signal.type);
  const shape = known ? SHAPES[/** @type {keyof typeof SHAPES} */ (signal.type)] : null;
  if (!shape) return `"${String(signal.type)}" is not a signal type`;
  for (const [field, kind] of Object.entries(shape)) {
    const given = signal[field];
    if (Array.isArray(kind)) {
      if (!kind.includes(given)) return `${signal.type} needs ${field} to be one of ${kind.join(", ")}`;
    } else if (typeof given !== kind) {
      return `${signal.type} needs ${field}, a ${kind}`;
    }
  }
  return null;
}

/**
 * @typedef {object} Bus one place a call's signals pass through
 * @property {(signal: Signal) => void} emit
 * @property {(listener: (signal: Signal) => void) => () => void} on listen; the answer stops listening
 */

/**
 * @returns {Bus}
 */
export function createBus() {
  /** @type {Set<(signal: Signal) => void>} */
  const listeners = new Set();
  return {
    emit(signal) {
      const wrong = fault(signal);
      if (wrong) throw new TypeError(wrong);
      for (const listener of [...listeners]) listener(signal);
    },
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
