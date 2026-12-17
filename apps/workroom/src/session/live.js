/**
 * The live session: one real call with the persona.
 *
 * It asks for the microphone, mints at this server's `/nuance-live-session`,
 * connects the SDK's conversation with the camera off, and puts her picture
 * and voice on the page's two elements. What the session sends is normalized
 * onto the bus (`normalize.js`), beside the person's own voice from the
 * microphone gate (`mic.js`). Each call of an instrument's tool goes to the
 * desk, and its answer goes back when the desk gives it, which is how held
 * work stays held. What the page decides about the work (a hold, its end, a
 * nudge) reaches the persona as quiet lines (`prompt.js`), and never once the
 * call is ending. A mark of the person's vanishing pen reaches her the same
 * way: one quiet line a mark, timed and worded by how the floor stands, that
 * never asks for a turn.
 *
 * The SDK, the media helper and the developer panel are loaded when first
 * needed, never at import, so this module runs wherever its parts are given.
 */
import { MARK_GONE, MARK_MS, NAME, TAKEN_LINE, TYPED_LINE, UNREAD_LINES, canvasLine, heldLine, markLine, nudgeLine, resumedLine, unreadMark } from "../prompt.js";
import { WITH_MS, createHeard } from "./heard.js";
import { createMic as createGatedMic } from "./mic.js";
import { REMARK_GAP_MS, createNormalizer } from "./normalize.js";

/** @typedef {import("./contract.js").Session} Session */
/** @typedef {import("./contract.js").SessionParts} SessionParts */
/** @typedef {import("./contract.js").CallState} CallState */
/** @typedef {import("./contract.js").Reading} Reading */
/** @typedef {import("../signals/signals.js").Signal} Signal */

/** Where this server mints a session. */
export const SESSION_ROUTE = "/nuance-live-session";

/** Where the page reports what it saw. The server drops it unless it was started with DEBUG=1. */
export const DEBUG_ROUTE = "/debug";

/** The most characters one tool result, or one typed turn, may carry. */
export const RESULT_MAX = 24_000;

/** The line under her name once the call is live. A driver waits for a status that starts "Connected." */
export const LIVE_STATUS = `Connected. Tell ${NAME} what to make.`;

/** The line while the page has joined and the session has yet to say it has started: she is not there to hear anything. */
export const JOINING_STATUS = `${NAME} is joining…`;

/** How long the page waits for `session.started` once it has joined, before it says she did not. */
export const JOIN_MS = 30_000;

/** The most times her answer to one typed remark is asked for. */
export const ASKS_MAX = 3;

/** How long after a step's results have gone back her answer is asked for again: by then the SDK's sends are on their way. */
export const ASK_AGAIN_MS = 300;

/** How long after a step's results did not go they are sent again, try by try. */
export const RESEND_MS = Object.freeze([1_000, 2_000, 4_000, 8_000]);

/** The line while she cannot answer typed words because the work, and so its results, is held. */
const PAUSED = `${NAME} can't answer typed words while paused. Say it, or type go on.`;

/** The line when she cannot be given a turn to answer typed words at all. */
const UNANSWERED = `${NAME} can't answer typed words right now. Say it aloud.`;

/** How the session words its refusal of a result for a call it does not wait for. */
const NO_CALL = /no tool call found/i;

/** What the session's own word for an end is in the SDK's. */
const END_REASONS = { content: "policy-violation", age_check: "age-check", expired: "time-limit", connection_lost: "connection-lost" };

/**
 * Why this server would not give the page a call.
 *
 * @param {number} status the HTTP status of its answer; 0 when it never answered
 * @returns {string}
 */
export function mintProblem(status) {
  if (status === 429) return "Too many calls from here in the last minute. Wait, then try again.";
  if (status === 503) return "Calls aren't set up here yet. The page's API key needs checking.";
  if (status === 403) return "Calls can't be started from this address.";
  return "Couldn't start. Try again.";
}

const MICROPHONE = {
  "permission-denied": `${NAME} needs your microphone. Allow it for this page, then try again.`,
  "device-not-found": "No microphone was found. Plug one in, then try again.",
  "device-in-use": "Another app is using your microphone. Close it, then try again.",
};

/** Why the browser would not open the microphone, by the name of what it threw: the reasons the SDK gives for the same. */
const MICROPHONE_REASONS = new Map([
  ["NotAllowedError", "permission-denied"],
  ["SecurityError", "permission-denied"],
  ["NotFoundError", "device-not-found"],
  ["OverconstrainedError", "device-not-found"],
  ["NotReadableError", "device-in-use"],
  ["AbortError", "device-in-use"],
]);

/**
 * Asks the browser for the microphone and lets it go again, as the SDK does when it connects. Asked before a
 * call is minted, a microphone that is refused costs no token.
 *
 * @param {{getUserMedia?: (constraints: object) => Promise<{getTracks: () => {stop: () => void}[]}>}} [devices]
 * @returns {Promise<void>} rejects, with an error named and shaped as the SDK's `MediaAccessError`, when it did not open
 */
export async function checkMicrophone(devices = globalThis.navigator?.mediaDevices) {
  // A browser that cannot be asked here is left to the SDK, which asks as it connects.
  if (typeof devices?.getUserMedia !== "function") return;
  let stream;
  try {
    stream = await devices.getUserMedia({ audio: true });
  } catch (cause) {
    const reason = MICROPHONE_REASONS.get(cause?.name) ?? "unknown";
    throw Object.assign(new Error(`the microphone did not open: ${reason}`), { name: "MediaAccessError", device: "microphone", reason });
  }
  for (const track of stream?.getTracks?.() ?? []) track.stop();
}

/** When an allowance renews, as a time of day where the person is; nothing for a time that cannot be read. */
function timeOfDay(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * Why a call that was asked for did not start.
 *
 * @param {object} failure
 * @param {any} [failure.error] what the SDK threw from `connect()`, or carried on the `session-ended` of a start it refused
 * @param {boolean} [failure.refused] the service refused the call, as opposed to the call failing on its way
 * @returns {string}
 */
export function connectProblem({ error, refused = false } = {}) {
  switch (error?.name) {
    case "MediaAccessError":
      return MICROPHONE[error.reason] ?? "Your microphone didn't open. Check it, then try again.";
    case "ActiveSessionError":
      return "Another call is running, maybe in another tab. End it and try again.";
    // These carry a notice written for the person, shown as it was sent.
    case "PolicyCurfewError":
    case "MaintenanceError":
    case "GuestLimitError":
      return error.message || "Calls are paused right now. Try again later.";
    case "ApiError": {
      const busy = error.code === "capacity_unavailable" || error.status === 429 || error.status === 503;
      if (!busy) break;
      if (error.status !== 429 || !error.renewsAt) return `${NAME} is busy right now. Try again in a moment.`;
      // Today's allowance of calls is spent: it comes back at a time the answer names.
      const back = timeOfDay(error.renewsAt);
      return back ? `Today's calls are used up. They're back at ${back}.` : "Today's calls are used up. Try again later.";
    }
    default:
      break;
  }
  const refusal = refused || ["ApiError", "LegalRequiredError"].includes(error?.name);
  return refusal ? "Calls can't be started from this page right now." : "Couldn't start. Try again.";
}

/** The SDK's events that come many times in a call and say nothing of how its start went. */
const QUIET_EVENTS = Object.freeze(["speaking-changed", "time-remaining", "tracks-changed", "microphone-changed", "mic-silent-changed", "network-changed"]);

/**
 * What the service said of an ending it made, for the server's log: its words, and the kind of error the SDK
 * carried. Nothing when it said nothing.
 *
 * @param {{message?: string, error?: any}} event
 * @returns {{said?: string, error?: string}}
 */
function why(event = {}) {
  const said = typeof event.message === "string" ? event.message.slice(0, 300) : "";
  const error = event.error ? [event.error.name, event.error.code, event.error.status].filter((part) => part !== undefined && part !== null && part !== "").join(" ") : "";
  return { ...(said ? { said } : {}), ...(error ? { error } : {}) };
}

/**
 * Why a call that was live is over.
 *
 * @param {{reason?: string, endReason?: string, message?: string, error?: any}} event the SDK's `session-ended`, the
 *   same made from the session's `session.closed`, or `{reason: "hung-up"}` when the person ended the call
 * @returns {string}
 */
export function ending(event = {}) {
  if (event.reason === "hung-up") return "You ended the call.";
  // The service refused the session just after the page joined: the call never started, and reads as one that did not.
  if (event.reason === "refused") return connectProblem({ error: event.error, refused: true });
  // A safety check ended it: the words are the service's to give.
  if (event.reason === "policy-violation" || event.reason === "age-check") return event.message || "This call was ended.";
  if (event.reason === "time-limit") return "Time's up for this call.";
  if (event.reason === "connection-lost") return "The connection dropped, so the call ended.";
  if (event.endReason === "end_call") return `${NAME} ended the call.`;
  if (event.endReason === "error") return `Something went wrong on ${NAME}'s side, so the call ended.`;
  return "The call ended.";
}

/**
 * The line for a wait while a call joins, or null for an event that is not a wait.
 *
 * @param {{type: string, position?: number, estimatedWaitSeconds?: number | null, preparing?: boolean}} event
 * @returns {string | null}
 */
export function waiting(event) {
  const onTheWay = `${NAME} is on the way. This can take up to half a minute.`;
  if (event.type === "avatar-preparing") return onTheWay;
  if (event.type === "avatar-connected") return "Almost there…";
  if (event.type !== "queue-changed") return null;
  if (event.preparing || !(event.position > 0)) return onTheWay;
  const seconds = event.estimatedWaitSeconds;
  const wait = !(seconds > 0) ? "" : seconds < 90 ? "about a minute" : `about ${Math.round(seconds / 60)} minutes`;
  return `${NAME} is busy. You're number ${event.position + 1} in the queue${wait ? `, ${wait} away` : ""}.`;
}

/** A result as it may be sent: text over the limit is cut and says so, since a longer one would strand its task. */
function fit(text) {
  const note = "\n[cut: the result was too long to send whole]";
  return text.length > RESULT_MAX ? `${text.slice(0, RESULT_MAX - note.length)}${note}` : text;
}

/** One session event in the shape the developer panel's recorder reads. */
function forThePanel(event) {
  const type = String(event?.type ?? "");
  if (type === "session.output_transcript.delta" || type === "session.input_transcript.delta") {
    const role = type.startsWith("session.output") ? "assistant" : "user";
    return { kind: "transcript.fragment", category: "transcript", payload: { role, text: String(event.delta ?? "") } };
  }
  // A task's own stream, under its inner name, joined per task where it is text.
  if (type === "response.event") return { kind: String(event.event?.type ?? type), category: "task", request_id: event.delegation_id ?? null, payload: event.event ?? {} };
  return { kind: type, category: "session", payload: event };
}

/**
 * What the developer panel listens to. The panel is mounted once a page and outlives each call, so it is handed
 * this and never a session: whichever call is on speaks through it.
 */
function createHub() {
  const listeners = new Set();
  /** @type {((callId: string, output: unknown) => Promise<void>) | null} sends a result on the call that is on */
  let sender = null;
  return {
    /** What the panel is handed: every event, and the one method it wraps to see results. */
    dev: {
      onEvent(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      sendToolResult(callId, output) {
        return sender ? sender(callId, output) : Promise.reject(new Error("no session is open"));
      },
    },
    /** Call each listener, and keep one that throws from reaching the SDK, which would report it as a page error. */
    tell(event) {
      for (const fn of [...listeners]) {
        try {
          fn(event);
        } catch (error) {
          console.warn("[workroom] the developer panel threw:", error);
        }
      }
    },
    use(send) {
      sender = send;
    },
    /** @type {Promise<unknown> | null} the panel being mounted, once asked for */
    mounted: null,
  };
}

/** One hub for each way of mounting a panel: the page has one way, so one panel, however many calls it makes. */
const hubs = new WeakMap();

function hubFor(openPanel) {
  if (!hubs.has(openPanel)) hubs.set(openPanel, createHub());
  return hubs.get(openPanel);
}

/** Mounts the shared developer panel. */
async function mountPanel(dev, options) {
  const { mountDevPanel } = await import("@nuance-app-library/dev-panel");
  return mountDevPanel(dev, options);
}

/** An id for whoever uses this browser, kept so a person's calls count as one person's. Opaque: never a name. */
function visitor(storage) {
  const fresh = () => `workroom-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
  try {
    const kept = storage?.getItem("workroom.visitor");
    if (kept) return kept;
    const made = fresh();
    storage?.setItem("workroom.visitor", made);
    return made;
  } catch {
    return fresh();
  }
}

/** Whether the page was asked for with `?dev=1`. */
function devAsked(location) {
  try {
    return new URLSearchParams(location?.search ?? "").get("dev") === "1";
  } catch {
    return false;
  }
}

/**
 * @typedef {object} LiveOptions what a test passes in place of the real parts
 * @property {(options: object) => any} [createConversation] the SDK's `createNuanceConversation`, or a stand-in; may be async
 * @property {(options: object) => any} [createMedia] `createAvatarMedia` from the media helper, or a stand-in; may be async
 * @property {typeof createGatedMic} [createMic]
 * @property {() => Promise<void>} [checkMicrophone] asks for the microphone before a call is minted; rejects as
 *   the SDK's `connect()` does when the microphone does not open
 * @property {(dev: object, options: {serverLog: string}) => unknown} [openPanel] mounts the developer panel; called
 *   once however many sessions are made with it, and only on `?dev=1`
 * @property {typeof globalThis.fetch} [fetch]
 * @property {() => number} [now] the page's clock, in milliseconds
 * @property {(fn: () => void, ms: number) => unknown} [setTimeout]
 * @property {(id: unknown) => void} [clearTimeout]
 * @property {{search?: string}} [location]
 * @property {{getItem: (key: string) => string | null, setItem: (key: string, value: string) => void}} [storage]
 */

/**
 * @param {SessionParts & LiveOptions} parts
 * @returns {Session & {mute: (on: boolean) => Promise<boolean>, dev: object}}
 *   `mute` turns the person's microphone off and on, and answers whether it is now muted. `dev` is what the
 *   developer panel is handed.
 */
export function createLiveSession({
  bus,
  desk,
  show,
  video,
  audio,
  createConversation = async (options) => (await import("@nuancelabs/js-sdk")).createNuanceConversation(options),
  createMedia = async (options) => (await import("@nuance-app-library/avatar-media")).createAvatarMedia(options),
  createMic = createGatedMic,
  checkMicrophone: microphone = checkMicrophone,
  openPanel = mountPanel,
  fetch: fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => globalThis.performance?.now() ?? Date.now(),
  setTimeout: later = (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: cancel = (id) => globalThis.clearTimeout(id),
  location = globalThis.location,
  storage,
}) {
  /** @type {CallState} */
  let state = "idle";
  /** Counts starts and ends, so a start that was overtaken stops where it is. */
  let run = 0;

  /** @type {any} the SDK's conversation of the call that is on */
  let conversation = null;
  /** The conversation that is hanging up: its last events are still heard. */
  let closing = null;
  let normalizer = createNormalizer({ now });
  /** Runs out when a task that waits for its next step is due to end. */
  let lapseTimer = null;
  /** @type {any} */
  let media = null;
  let stopMedia = null;

  /** `session.started` has come: from here the session takes events. */
  let started = false;
  /** Runs out when the page has joined and `session.started` has not come. */
  let joinTimer = null;
  let presented = false;
  /** Her first reply has been asked for. */
  let opened = false;
  let sent = 0;
  /** What each event the page sent was for, by its id, so a refusal can be read. */
  const purposes = new Map();

  /** The calls handed to the desk and not yet answered, by id. */
  const open = new Map();
  /**
   * The step under way of each task that has made a call, by the task's id, until its results have gone back:
   * each call's result as the SDK sends it, or null until the desk gives one. The SDK sends a step's results
   * together, once the step is complete and every call of it has one, and forgets the step as it does, so
   * results that did not go are the page's to send again.
   * `n` is the step's number among all the steps of the call, which the desk is given with each call of it.
   * @type {Map<string, {n: number, results: Map<string, string | null>, complete: boolean, unsent: boolean, resent: Set<string>}>}
   */
  const steps = new Map();
  /** How many steps have begun in this session's calls. */
  let stepsBegun = 0;
  /** Results that did not go are being sent again. */
  let resending = false;
  let resendTimer = null;
  let resendTries = 0;
  /** The task each event that sent a step's results again was for, by the event's id, so a refusal of one names its task. */
  const resentFor = new Map();
  /** Tasks whose results, sent again, the session would not take: it gave them up with no word of it. */
  const givenUp = new Set();

  let speaking = false;
  let caption = "";
  /** The person's words on show are newer than her reply under way. */
  let heardFresh = false;
  /** The row that shows what the page heard, and the one thing that writes it: the person's words, and what a mark of theirs was read as. */
  let row = createHeard({ show: tell, now, front: () => desk.front?.() });
  /** The person's remark under way has had its first words, and has not settled or been answered; and when its newest words came. */
  let remarking = false;
  let wordsAt = -Infinity;
  /** When the remark the person is in, or their last, began: with their voice where the gate heard it, else at its first words. */
  let remarkAt = -Infinity;

  /** @type {{stop: () => void, hear?: (track: MediaStreamTrack | null) => void} | null} */
  let mic = null;
  let micTrack = null;
  /** The person is speaking, by the SDK's own word, used while there is no gate. */
  let voiced = false;
  /** When the person's voice last began and last stopped, and when the newest task was handed off, on the page's clock. */
  let voiceBeganAt = -Infinity;
  let voiceEndedAt = -Infinity;
  /** When the person last typed a line to her: typed words are words a mark may be made with, as spoken ones are. */
  let typedAt = -Infinity;
  let handedAt = -Infinity;

  /**
   * A mark of the person's vanishing pen that named something: what the page read, when it was last made, the
   * instrument it was made on (none for a mark on her own panel), and whether its line has gone to her.
   * @typedef {{reading: Reading, at: number, front: string | null, told: boolean}} Mark
   */
  /** The person's newest mark. @type {Mark | null} */
  let marked = null;
  /**
   * That mark's line waits: "words" for the person's next words, while something of hers is in hand; "reply"
   * for the reply she is in to end. Null when none waits.
   * @type {"words" | "reply" | null}
   */
  let markDue = null;
  /** The last mark she was told of, whether it named a place or her own panel. @type {Mark | null} */
  let lastTold = null;
  /**
   * The mark her thread says "this" means: the last one with a place whose line went, until a newer one's goes
   * or it is taken back.
   * @type {Mark | null}
   */
  let meant = null;
  /** The mark each line about a mark was for, by the line's event id, so a refusal of one names its mark. @type {Map<string, Mark>} */
  const markOf = new Map();

  let held = false;
  /** What took the work, as she was told it: stop, bid, talk or hands; null for a hold of no kind, and for none. */
  let heldAs = null;
  /** The page's reason for the hold, in the words it showed the person. */
  let heldWhy = "";
  /** She has had the line that says the work is held. */
  let heldTold = false;
  /** Her own stop (`canvas_stop`) ended the work's tasks, and she has handed nothing off since: nothing goes on by itself. */
  let stopped = false;
  /** The call's tasks, in the order they were handed off. @type {string[]} */
  let handedOff = [];
  /** The call's end has gone to the bus: from here nothing more is sent to her. */
  let leaving = false;
  /** The lines about a hold go to her one after another, each worded as it is sent. */
  let lines = Promise.resolve();
  /**
   * What became of the work as a hold ended, when the line that says so did not go; null when none is owed.
   * @type {{stopped: boolean, goes: boolean, gone: boolean} | null}
   */
  let resumedOwed = null;
  /** The canvas changed by hand since she was last told how it stands. */
  let noteDue = false;
  /** The line that says so was sent as the person spoke or typed, and did not go. */
  let noteOwed = false;
  /** Her answer to typed words was refused while a tool result was owed, and is asked for again once none is. */
  let askOwed = false;
  /** How many times her answer to the typed words on show has been asked for. */
  let asks = 0;
  /** She was given a turn to answer them by an instruction: that is tried once for a typed remark. */
  let instructed = false;
  let askTimer = null;

  let status = "";
  /** What is wrong during a call, by what it is about; the newest is on show. */
  const cautions = new Map();

  const hub = hubFor(openPanel);
  const dev = hub.dev;
  const tellPanel = hub.tell;
  const panelAsked = devAsked(location);
  /** Stops hearing the desk; set while a call is on. */
  let stopDesk = null;

  /** Posts to the server's log. Losing a report is fine; breaking the page for one is not. */
  function report(kind, detail = {}) {
    try {
      // The report's own kind and time go last, so no detail of the same name can stand in for them.
      const body = JSON.stringify({ ...detail, kind, at: Date.now() });
      void Promise.resolve(fetchImpl(DEBUG_ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true })).catch(() => {});
    } catch {
      // No fetch here.
    }
  }

  function tell(showing) {
    try {
      show(showing);
    } catch (error) {
      console.warn("[workroom] the page could not show the call:", error);
    }
  }

  /** Says what is wrong about one thing, or with an empty line that it no longer is. */
  function caution(about, line) {
    if (line) {
      cautions.delete(about);
      cautions.set(about, line);
      tell({ problem: line });
      return;
    }
    if (!cautions.delete(about)) return;
    const left = [...cautions.values()];
    if (left.length > 0) {
      tell({ problem: left[left.length - 1] });
    } else {
      tell({ problem: "" });
      tell({ status });
    }
  }

  /** Puts signals on the bus and draws what follows from them. */
  function emit(signals) {
    for (const heard of signals) {
      // A live call's canvas work is paced: a task makes a step's calls at once, and the desk answers
      // each when it has been drawn. The page's model is told, since it then turns for work that will last.
      const signal = heard.type === "call.start" ? { ...heard, paced: true } : heard;
      // The page may call back as it hears a signal, so what `hold` and `nudge` read is set before it does.
      if (signal.type === "call.end") leaving = true;
      else if (signal.type === "work.start") {
        stopped = false;
        if (!handedOff.includes(signal.id)) handedOff.push(signal.id);
      }
      // A hold's end that is owed is told as things stand when it goes. With a task handed off since, the
      // work that was held is over and something is under way; with every task over, nothing is.
      if (resumedOwed !== null) {
        const idle = resumedOwed.stopped || !resumedOwed.goes;
        if (signal.type === "work.start" && idle) resumedOwed = { stopped: false, goes: true, gone: true };
        else if (signal.type === "work.end" && !idle && normalizer.tasks().length === 0) resumedOwed = { ...resumedOwed, goes: false };
      }
      try {
        bus.emit(signal);
      } catch (error) {
        console.warn("[workroom] a signal was not taken:", error);
      }
      reflect(signal);
    }
  }

  /** @param {Signal} signal */
  function reflect(signal) {
    switch (signal.type) {
      case "user.words":
        heardFresh = true;
        if (between()) remarkBegins(withWords() ? voiceBeganAt : now());
        remarking = true;
        wordsAt = now();
        row.words(signal.text);
        void withTheirWords();
        break;
      case "user.turn":
        heardFresh = true;
        // A remark that settles with none of its words heard before begins here.
        if (between()) remarkBegins(withWords() ? voiceBeganAt : now());
        remarking = false;
        row.words(signal.text);
        break;
      case "agent.voice.start":
        speaking = true;
        caption = "";
        heardFresh = false;
        // What the person says after this is a new remark.
        remarking = false;
        row.answered();
        tell({ speaking: true, caption: "" });
        // Whatever was said of typed words that did not reach her, or that she could not answer, is behind her reply.
        caution("say", "");
        break;
      case "agent.words":
        // The pieces carry their own spaces: joined as they come, shown without the one at either end.
        caption = `${caption}${signal.text}`.replace(/\s+/g, " ");
        tell({ caption: caption.trim() });
        break;
      case "agent.voice.end":
        speaking = false;
        // What the person said stays on show while she answers it, and goes when she has.
        tell(heardFresh ? { speaking: false } : { speaking: false, heard: "" });
        if (!heardFresh) row.clear();
        // A mark made while she spoke is told now, by itself, when nobody is speaking. With work in hand she
        // finishes it first: the mark then goes only with the person's next words, and never as her report ends.
        if (markDue === "reply" && inHand()) markDue = "words";
        else if (markDue === "reply" && !withWords()) void sendMark({ alone: true });
        break;
      case "work.start":
        handedAt = now();
        // A task that starts while the work is held gets no wait line either.
        if (held) void send({ type: "session.thinking.append", delegation_id: null, content: "" }, "wait-line");
        break;
      case "work.end":
        // What is left of the task's performance plays out quickly: her words on it are next.
        try {
          desk.finish(signal.id);
        } catch (error) {
          console.warn("[workroom] the desk could not finish a task:", error);
        }
        break;
      default:
        break;
    }
  }

  const canSend = () => conversation !== null && started && !leaving;

  /** A tool result is owed that the page knows of: a call is with the desk, or a step's results have not gone back. */
  const owing = () => steps.size > 0;

  /** Whether any step's results did not go, and wait to be sent again. */
  const stranded = () => [...steps.values()].some((step) => step.unsent);

  /**
   * Hands one event to the SDK for the session. It gets an `event_id`, which an `error` that answers it names
   * as `client_event_id`.
   *
   * @param {any} live the conversation it goes on
   * @param {Record<string, unknown>} event
   * @param {string} purpose what it is for, in a word, for the log and for reading a refusal
   * @returns {Promise<string>} the event's id; rejects when it did not go
   */
  async function post(live, event, purpose) {
    const id = `wr_${(sent += 1)}`;
    const out = { ...event, event_id: id };
    purposes.set(id, purpose);
    if (purposes.size > 60) purposes.delete(purposes.keys().next().value);
    await live.sendInterfaceEvent(out);
    tellPanel({ type: "data-event", event: { kind: `sent: ${out.type}`, category: "page", payload: out } });
    return id;
  }

  /**
   * Sends one event to the session.
   *
   * @param {Record<string, unknown>} event
   * @param {string} purpose what it is for, in a word, for the log and for reading a refusal
   * @returns {Promise<string | null>} the event's id, or null when it did not go
   */
  async function send(event, purpose) {
    // Nothing is sent before `session.started`: an earlier event can be lost with no error. Nor as the call ends.
    if (!canSend()) return null;
    // Results that did not go are owed first: what the page says next is for a session that has them.
    if (stranded()) await resend();
    const live = conversation;
    if (!live || !canSend()) return null;
    try {
      return await post(live, event, purpose);
    } catch (error) {
      console.warn(`[workroom] ${event.type} did not go: ${error?.message ?? error}`);
      return null;
    }
  }

  /**
   * Sends again the results of each step whose results did not go, as the events the SDK would have sent: one
   * for each call's result, then the one that hands them back. What still does not go is tried again later.
   */
  async function resend() {
    if (resending) return;
    resending = true;
    try {
      for (const [task, step] of [...steps]) {
        const live = conversation;
        if (!step.unsent || !live || !canSend()) continue;
        try {
          for (const [callId, output] of step.results) {
            if (step.resent.has(callId)) continue;
            resentFor.set(await post(live, { type: "response.item.create", item: { type: "function_call_output", call_id: callId, output } }, "result"), task);
            step.resent.add(callId);
          }
          resentFor.set(await post(live, { type: "response.create" }, "resume"), task);
        } catch {
          // The room is still not there.
          continue;
        }
        if (steps.get(task) !== step) continue;
        report("tool.resent", { task, calls: [...step.results.keys()] });
        gone(task);
      }
    } finally {
      resending = false;
    }
    resendLater();
  }

  /** Tries the results that did not go again in a while, a few times; after that the page's next send takes them. */
  function resendLater() {
    if (!stranded()) {
      cancel(resendTimer);
      resendTimer = null;
      resendTries = 0;
      return;
    }
    if (resendTimer !== null || resendTries > RESEND_MS.length) return;
    if (resendTries === RESEND_MS.length) {
      resendTries += 1;
      console.warn("[workroom] results that did not go are still not sent: they go with the next thing the page sends, or when the room is back");
      return;
    }
    resendTimer = later(() => {
      resendTimer = null;
      void resend();
    }, RESEND_MS[resendTries]);
    resendTries += 1;
  }

  /** A step's results did not go: they are kept, and sent again when a send works. */
  function strand(step) {
    step.unsent = true;
    resendLater();
  }

  /** A step's results have gone back: nothing of it is owed, and an answer that waited on them may be asked for. */
  function gone(task) {
    steps.delete(task);
    askLater();
  }

  /** Every call of a step has its result. */
  const whole = (step) => step.results.size > 0 && [...step.results.values()].every((result) => result !== null);

  /**
   * A step is complete: the SDK sends its results once every call of it has one, which may be now. It sends
   * them from its own handler for the step's last event and tells nobody when that send fails, as it does
   * while the room is not connected: a whole step is taken as sent only when the room can send.
   */
  function completed(task) {
    const step = steps.get(task);
    if (!step) return;
    step.complete = true;
    if (!whole(step) || step.unsent) return;
    if (conversation?.state === "connected") gone(task);
    else strand(step);
  }

  const quiet = (content, purpose) => send({ type: "session.thinking.append", delegation_id: null, content }, purpose);

  function brief() {
    try {
      return String(desk.brief() ?? "");
    } catch {
      return "";
    }
  }

  /**
   * Tells her how the canvas stands after the person's own changes, once, as they start to speak or type.
   * When the line does not go, it is owed until the room is back; one that goes covers what was owed.
   */
  async function sendNoteIfDue() {
    if (!noteDue || !canSend()) return;
    noteDue = false;
    noteOwed = false;
    if ((await quiet(canvasLine(brief()), "canvas")) === null) noteOwed = true;
  }

  /** Something of hers is in hand: a task under way that is not held, or a result owed with no hold. A hold is not her working. */
  const inHand = () => !held && (owing() || normalizer.tasks().length > 0);

  /** The person is speaking, or has just been, or has just typed a line. */
  const withWords = () => voiced || now() - Math.max(voiceEndedAt, typedAt) <= WITH_MS;

  /** A task was handed off since the person began to speak, or typed their line: a mark lifted now comes after its request. */
  const late = () => Math.max(voiceBeganAt, typedAt) > -Infinity && handedAt >= Math.max(voiceBeganAt, typedAt);

  /** The instrument a mark was made on is still in front. A mark on her own panel is on none, and a desk that cannot say is taken to have it there. */
  function inFront(one) {
    if (one.front === null) return true;
    try {
      return (desk.front?.() ?? one.front) === one.front;
    } catch {
      return true;
    }
  }

  /**
   * Whether a mark still says what "this" means at a moment: it is no more than twenty seconds old then, and
   * its instrument is in front now.
   *
   * @param {Mark} one
   * @param {number} [at] the moment, on the page's clock: now, or when the remark that may mean it began
   */
  const means = (one, at = now()) => at - one.at <= MARK_MS && inFront(one);

  /** Two marks made on one place: the second is not another to tell her of. */
  const same = (one, other) => one.reading.ref === other.reading.ref && one.reading.also === other.reading.also && one.reading.said === other.reading.said;

  /** Keeps which mark a line was for until the session can no longer refuse it by its id. */
  function lineOf(one, id) {
    markOf.set(id, one);
    if (markOf.size > 60) markOf.delete(markOf.keys().next().value);
  }

  /**
   * The person is between remarks, so their next recognized words begin one: none is under way, or the one
   * that was has gone quiet for as long as the normalizer takes a remark nobody answered to be over.
   */
  const between = () => !remarking || now() - wordsAt > REMARK_GAP_MS;

  /** A remark of the person's begins: spoken, as its first words are heard, or typed. */
  function remarkBegins(at) {
    remarkAt = at;
    row.begin(at);
  }

  /**
   * Sends the newest mark's line, once, while the mark still says what "this" means. A line that does not go is
   * not owed: a mark is of its moment.
   *
   * @param {{alone?: boolean, late?: boolean}} how as `markLine` takes it
   */
  async function sendMark(how) {
    const mine = marked;
    markDue = null;
    if (mine === null || !means(mine) || !canSend()) return;
    // Told from here, before the line is on its way: the mark settling as it was read at its lift is not another.
    const before = lastTold;
    lastTold = mine;
    mine.told = true;
    const id = await quiet(markLine(mine.reading, how), "mark");
    if (id === null) {
      mine.told = false;
      if (lastTold === mine) lastTold = before;
      return;
    }
    report("mark.told", { ref: String(mine.reading.ref ?? ""), as: how.late ? "late" : how.alone ? "alone" : "beside" });
    lineOf(mine, id);
    // A mark on her own panel names no place: nothing of it says what "this" means.
    if (unreadMark(mine.reading) !== null) meant = mine;
  }

  /**
   * The person's next words have come, spoken or typed: what she is owed with them goes first, in order. The
   * canvas as it stands after their own changes; then a mark's line that waited, which is the newest note; and
   * where a mark she was told of no longer says what "this" means in these words, one line that takes it back,
   * once, and never into silence.
   */
  async function withTheirWords() {
    await sendNoteIfDue();
    if (markDue !== null) await sendMark({ alone: false });
    const old = meant;
    if (old === null || means(old, remarkAt) || !canSend()) return;
    // A newer mark's line has gone since, or is on its way: it says what "this" means now, and a line that
    // took the older mark back after it would read as taking the newer one back.
    if (lastTold !== null && lastTold !== old && lastTold.told && unreadMark(lastTold.reading) !== null) return;
    // Taken back, it is a mark she has not been told of: the same place marked after this is told afresh.
    meant = null;
    old.told = false;
    if ((await quiet(MARK_GONE, "mark-gone")) !== null || meant !== null || !canSend()) return;
    // The line did not go: what she was told of still stands in her thread.
    meant = old;
    old.told = true;
  }

  /**
   * The person made a mark with the vanishing pen, and the page read it (`Session.mark`). It is shown where the
   * page shows what it heard, and she is told once for a mark, in a quiet line that is never followed by an
   * ask: at once beside the person's words, worded as late where their request has been handed off since they
   * began to speak; with their next words while something of hers is in hand; as her reply ends while she is
   * speaking; and otherwise at once and by itself, so she may say what it is.
   *
   * @param {Reading} reading already masked by the desk
   * @param {{settled?: boolean}} [how] false at a lift of the pen that a further stroke may follow
   */
  function mark(reading, { settled = true } = {}) {
    if (state !== "live" || !canSend()) return;
    if (reading?.on === "nothing" || !String(reading?.said ?? "").trim()) {
      // A mark on no place is shown, once no stroke has followed it, and no more: she is told nothing of it.
      if (!settled) return;
      heardFresh = true;
      row.mark("nothing", { stays: false });
      return;
    }
    // Before it has settled a mark is acted on only beside the person's words: their turn settles half a second
    // after their last word, and a line that waited for a further stroke would come after the request it is for.
    const spoken = withWords();
    if (!settled && !spoken) return;
    const at = now();
    /** @type {Mark} */
    const made = { reading, at, front: reading.on === "canvas" ? (reading.instrument ?? desk.front?.() ?? null) : null, told: false };
    report("mark", { ref: String(reading.ref ?? ""), settled });
    heardFresh = true;
    row.mark(String(reading.short ?? "").trim() || String(reading.said).trim(), { spoken, on: made.front, ref: reading.ref, also: reading.also });
    // The same place again, within twenty seconds of a mark she was told of and has not had taken back: its
    // twenty seconds start over, and she is not told twice. A mark that settles as it was told at its lift is
    // the commonest of these.
    const again = [lastTold, meant].find((old) => old !== null && old.told && same(old, made) && at - old.at <= MARK_MS);
    if (again) {
      again.at = at;
      marked = again;
      markDue = null;
      return;
    }
    marked = made;
    if (spoken) void sendMark(late() ? { late: true } : { alone: false });
    else if (inHand()) markDue = "words";
    else if (speaking) markDue = "reply";
    else void sendMark({ alone: true });
  }

  /** Her first reply, once the session takes events and she is in view: the canvas as it stands goes in first. */
  function openIfDue() {
    if (!started || !presented || opened) return;
    opened = true;
    void (async () => {
      const standing = brief();
      if (standing.trim() !== "") await quiet(canvasLine(standing, { byHand: false }), "canvas-start");
      noteDue = false;
      await send({ type: "response.create" }, "opening");
    })();
  }

  /** One task's step that the session has dropped: its calls can no longer be answered, and none of its results is owed. */
  function lose(task, why) {
    const ids = [];
    for (const [id, call] of open) {
      if (call.task !== task) continue;
      call.lost = true;
      open.delete(id);
      ids.push(id);
      report("tool.lost", { callId: id, name: call.name, task, why });
    }
    // What the desk has not made of them it does not make: nobody could be told of the change.
    if (ids.length) {
      try {
        desk.withdraw(ids);
      } catch (error) {
        console.warn("[workroom] the desk could not withdraw a step's calls:", error);
      }
    }
    if (steps.delete(task)) {
      resendLater();
      askLater();
    }
  }

  /** Asks her to answer what was typed. An ask that does not go is still owed. */
  function ask() {
    askOwed = false;
    asks += 1;
    void send({ type: "response.create" }, "ask").then((went) => {
      if (went !== null || !canSend()) return;
      askOwed = true;
      askLater();
    });
  }

  /** Asks for her answer to typed words a moment from now, if it is still owed then and no tool result is. */
  function askLater() {
    if (!askOwed) return;
    cancel(askTimer);
    askTimer = later(() => {
      askTimer = null;
      if (!askOwed || owing() || !canSend()) return;
      if (asks >= ASKS_MAX) instruct();
      else ask();
    }, ASK_AGAIN_MS);
  }

  /** Her answer was asked for, and refused because a tool result is owed. */
  function askRefused() {
    askOwed = true;
    // Results kept back with the work do not go until the hold is over, and an answer refused this often is
    // not coming for the asking: either way she is given her turn another way.
    if (held || asks >= ASKS_MAX) instruct();
    // Nothing the page knows of is owed: the results passed the ask on their way, so it is made again shortly.
    else if (!owing()) askLater();
    // Otherwise it is made again once the results the page has, or waits for, have gone back.
  }

  /**
   * Her turn to answer typed words, when she cannot be asked for it because a tool result is owed and stays
   * owed: an instruction, which the session takes while one is, and which owes her a turn.
   */
  function instruct() {
    if (!canSend()) return;
    // Tried once for these words already: there is no other way to her.
    if (instructed) {
      unanswered();
      return;
    }
    instructed = true;
    askOwed = false;
    cancel(askTimer);
    askTimer = null;
    report("instruct", { held, asks });
    void (async () => {
      const went = await send({ type: "session.instructions.append", delegation_id: null, content: TYPED_LINE }, "instruct");
      if (went === null) unanswered();
    })();
  }

  /**
   * She could not be given a turn to answer typed words: the person is told why no answer comes. Her answer
   * is asked for once the results have gone back, unless it has been asked for as often as it may be.
   */
  function unanswered() {
    if (!canSend()) return;
    caution("say", held ? PAUSED : UNANSWERED);
    askOwed = asks < ASKS_MAX;
    askLater();
  }

  /**
   * The session gave a task up with no word of it, and will not take its results: the task is over for the
   * page, and whoever runs the page is told once.
   */
  function giveUp(task) {
    if (givenUp.has(task)) return;
    givenUp.add(task);
    console.warn(`[workroom] the session gave up ${task} and does not take its results: the task is over for the page`);
    report("tool.given_up", { task });
    emit(normalizer.end(task));
  }

  /** Something the page sent was refused, or the session hit a problem. */
  function refused(event) {
    const code = String(event.error?.code ?? "");
    const purpose = purposes.get(event.error?.client_event_id) ?? "";
    const owed = code === "function_call_outputs_required";
    // Her answer to typed words cannot be asked for while a tool result is owed.
    if (purpose === "ask" && owed) {
      report("refused", { code, message: String(event.error?.message ?? ""), of: purpose });
      askRefused();
      return;
    }
    // Results sent again for a call the session does not wait for, or handed back to a session that still
    // asks for them: nothing the page has will move the task on. What else of that step is refused follows
    // from the same.
    const task = resentFor.get(event.error?.client_event_id);
    const unknown = purpose === "result" && NO_CALL.test(String(event.error?.message ?? ""));
    if (task !== undefined && (unknown || (purpose === "resume" && owed) || givenUp.has(task))) {
      report("refused", { code, message: String(event.error?.message ?? ""), of: purpose });
      giveUp(task);
      return;
    }
    if (purpose === "instruct") unanswered();
    // A note that quoted the canvas was refused for what the person wrote there: she is told, in the page's
    // own words alone, that there is something to read.
    if (code === "instructions_refused" && (purpose === "canvas" || purpose === "canvas-start")) void quiet(UNREAD_LINES[purpose], "canvas-unread");
    // A mark's line was refused the same way: the place goes in its stead, as her tools take it, with
    // none of what it holds. Where that does not reach her either, she was told of no mark to take back.
    if (code === "instructions_refused" && (purpose === "mark" || purpose === "mark-unread")) void unreadIfRefused(event.error?.client_event_id, purpose);
    // A nudge asked for while a result was owed after all is let go: the line she was sent stands by itself.
    const expected = purpose === "nudge" && owed;
    if (!expected) console.warn(`[workroom] the session refused ${purpose || "something"}: ${code} ${event.error?.message ?? ""}`);
    report("refused", { code, message: String(event.error?.message ?? ""), of: purpose });
  }

  /**
   * A line about a mark was refused: the mark's own line is followed, once, by the line that names its place
   * alone, where it has one.
   *
   * @param {string} id the refused line's event id
   * @param {string} purpose what that line was: "mark", or "mark-unread" for the line sent in its stead
   */
  async function unreadIfRefused(id, purpose) {
    const mine = markOf.get(id);
    if (mine === undefined) return;
    markOf.delete(id);
    const place = purpose === "mark" ? unreadMark(mine.reading) : null;
    const went = place === null ? null : await quiet(place, "mark-unread");
    if (went !== null) lineOf(mine, went);
    else if (meant === mine) meant = null;
  }

  /**
   * A task whose last step had nothing in it is over once it has begun no other in time: its end is put on the
   * bus as that time runs out, with no event of the session's to bring it.
   */
  function lapseLater() {
    cancel(lapseTimer);
    lapseTimer = null;
    const wait = normalizer.dueIn();
    if (wait === null) return;
    lapseTimer = later(() => {
      lapseTimer = null;
      emit(normalizer.due());
      lapseLater();
    }, wait);
  }

  /** One event from the session, as it was sent. */
  function hear(live, event) {
    const type = typeof event?.type === "string" ? event.type : "";
    if (type === "session.started") {
      started = true;
      cancel(joinTimer);
      joinTimer = null;
      if (state === "live" && status === JOINING_STATUS) {
        status = LIVE_STATUS;
        tell({ status });
      }
      // She has joined, and typed words can go: what was said of either while she had not no longer holds.
      caution("join", "");
      caution("say", "");
    } else if (type === "response.event") {
      // The SDK forgets a step's calls when the step fails, and when the task opens another step.
      const inner = event.event?.type;
      if (inner === "response.failed") lose(event.delegation_id, String(event.event?.response?.error?.code ?? "failed"));
      else if (inner === "response.created") lose(event.delegation_id, "superseded");
      else if (inner === "response.completed") completed(event.delegation_id);
    } else if (type === "info" && event.code === "delegation_cancelled" && typeof event.delegation_id === "string") {
      lose(event.delegation_id, "withdrawn");
    } else if (type === "error") {
      refused(event);
    }

    emit(normalizer.push(event));
    lapseLater();
    tellPanel({ type: "data-event", event: forThePanel(event) });

    if (type === "session.started") {
      report("session.started", { id: event.session?.id ?? null, expires_at: event.session?.expires_at ?? null });
      openIfDue();
    } else if (type === "session.closed" && conversation === live && state === "live") {
      void over({ reason: END_REASONS[event.reason] ?? "ended", endReason: event.reason, message: event.message });
    }
  }

  /** One call of an instrument's tool: it goes to the desk, and its answer goes back when the desk gives it. */
  function called(live, call) {
    const kept = { id: String(call.callId), task: String(call.delegationId ?? ""), name: String(call.name), lost: false };
    open.set(kept.id, kept);
    if (!steps.has(kept.task)) steps.set(kept.task, { n: (stepsBegun += 1), results: new Map(), complete: false, unsent: false, resent: new Set() });
    const step = steps.get(kept.task).n;
    steps.get(kept.task).results.set(kept.id, null);
    tellPanel({ type: "tool-call", call: { callId: kept.id, name: kept.name, arguments: call.arguments ?? {}, label: kept.task } });
    if (!panelAsked) report("tool.call", { callId: kept.id, name: kept.name, task: kept.task, arguments: call.arguments ?? call.argumentsJson ?? null });
    Promise.resolve()
      // Arguments that are not a JSON object go as they were written: the desk answers those as a bad call.
      .then(() => desk.call({ id: kept.id, task: kept.task, name: kept.name, arguments: call.arguments ?? call.argumentsJson ?? "{}", paced: true, step }))
      .catch((error) => ({ output: `The canvas could not run ${kept.name}: ${error?.message ?? error}`, isError: true }))
      .then((answer) => settle(live, kept, answer));
  }

  /** Sends a call's answer back, unless the call or its session is gone. */
  async function settle(live, kept, answer) {
    if (conversation !== live || kept.lost || !open.has(kept.id)) {
      report("tool.dropped", { callId: kept.id, name: kept.name, task: kept.task });
      return;
    }
    const isError = Boolean(answer?.isError);
    const text = fit(String(answer?.output ?? ""));
    // A refusal goes as the error shape the task reads as a failed call; anything else is a call that went through.
    const output = isError ? { error: { message: text.slice(0, 2_000) } } : text;
    open.delete(kept.id);
    const step = steps.get(kept.task);
    // Kept as the SDK sends it: text as it is, anything else as JSON.
    step?.results.set(kept.id, typeof output === "string" ? output : JSON.stringify(output));
    // The SDK sends a complete step's results as it is given the last of them.
    const last = step !== undefined && step.complete && whole(step);
    try {
      // Through `dev`, so a mounted developer panel records it.
      await dev.sendToolResult(kept.id, output, { isError });
      if (!panelAsked) report("tool.result", { callId: kept.id, name: kept.name, task: kept.task, isError, output: text.slice(0, 600) });
      if (last && steps.get(kept.task) === step) gone(kept.task);
    } catch (error) {
      console.warn(`[workroom] the result for ${kept.name} did not go: ${error?.message ?? error}`);
      report("tool.lost", { callId: kept.id, name: kept.name, task: kept.task, why: "not_sent" });
      // The SDK has forgotten the step it could not send: its results are the page's to send again.
      if (last && steps.get(kept.task) === step) strand(step);
    }
  }

  /** The person's voice by the SDK's own word, for a call with no gate on the microphone. */
  function voice(on) {
    const t = normalizer.time();
    if (t === null || on === voiced) return;
    voiced = on;
    if (on) {
      voiceBeganAt = now();
      // Between remarks, the words on show are an older remark's: a mark made now is not beside them.
      if (between()) row.begin();
    } else {
      voiceEndedAt = now();
    }
    // The session sends no word of the person's voice: in the developer panel's record these edges stand beside what it does send.
    tellPanel({ type: "data-event", event: { kind: on ? "voice: start" : "voice: end", category: "page", payload: { t } } });
    emit([{ t, type: on ? "user.voice.start" : "user.voice.end" }]);
  }

  const isMuted = () => {
    try {
      return Boolean(conversation?.user?.isMuted);
    } catch {
      return false;
    }
  };

  /**
   * Starts the gate on the person's microphone track, once there is one, and again when the track changes.
   * The gate is given her own audio track too, whenever that changes: her words are sent a moment after her
   * audio starts, and the gate's threshold has to be up from her first sound.
   */
  function tryMic() {
    if (!conversation) return;
    let track = null;
    try {
      track = conversation.user?.audioTrack?.mediaStreamTrack ?? null;
    } catch {
      // Not connected yet.
    }
    if (track && track !== micTrack) {
      stopMic();
      try {
        mic = createMic({ track, onVoice: voice, agentSpeaking: () => speaking, muted: isMuted });
        micTrack = track;
      } catch (error) {
        // No Web Audio here: the SDK's own word on who is speaking stands in.
        console.warn("[workroom] the microphone gate could not start:", error?.message ?? error);
        mic = null;
        micTrack = null;
      }
    }
    if (typeof mic?.hear !== "function") return;
    let hers = null;
    try {
      hers = conversation.avatar?.audioTrack?.mediaStreamTrack ?? null;
    } catch {
      // Not connected yet.
    }
    try {
      mic.hear(hers);
    } catch (error) {
      // The gate still has the session's word that she speaks, from her first word on.
      console.warn("[workroom] the microphone gate could not listen to her audio:", error?.message ?? error);
    }
  }

  function stopMic() {
    try {
      mic?.stop();
    } catch {
      // Already stopped.
    }
    mic = null;
    micTrack = null;
    voice(false);
  }

  function goLive(live) {
    if (conversation !== live || state !== "connecting") return;
    state = "live";
    // Until the session has started she is not there: the person is not told to speak to her yet.
    status = started ? LIVE_STATUS : JOINING_STATUS;
    tell({ state: "live", status });
    report("state", { state: "live", conversation: live.id ?? null });
    tryMic();
    // The page has joined, and the session has yet to say it has started. If it never does, she never joins.
    if (!started) {
      joinTimer = later(() => {
        joinTimer = null;
        if (conversation === live && state === "live" && !started) caution("join", `${NAME} didn't join. End the call and start again.`);
      }, JOIN_MS);
    }
    openIfDue();
  }

  /** Lets go of a call's parts. Its calls can no longer be answered. */
  function drop(live) {
    stopMic();
    stopDesk?.();
    stopDesk = null;
    try {
      stopMedia?.();
    } catch {
      // Already stopped.
    }
    stopMedia = null;
    media?.reset?.();
    for (const call of open.values()) call.lost = true;
    open.clear();
    steps.clear();
    purposes.clear();
    resentFor.clear();
    givenUp.clear();
    cautions.clear();
    for (const timer of [joinTimer, askTimer, resendTimer, lapseTimer]) cancel(timer);
    joinTimer = null;
    askTimer = null;
    resendTimer = null;
    lapseTimer = null;
    resendTries = 0;
    started = false;
    presented = false;
    askOwed = false;
    speaking = false;
    if (conversation === live) conversation = null;
  }

  /** A start that failed: the page says why. */
  function fail(live, problem) {
    if (live) drop(live);
    state = "problem";
    tell({ state: "problem", problem, speaking: false });
    report("problem", { problem });
  }

  /**
   * A call that was live is over.
   *
   * @returns {Promise<void>} settles when the room has been left
   */
  function over(event) {
    const live = conversation;
    if (!live || state !== "live") return Promise.resolve();
    const line = ending(event);
    // The person's speech ends before the call does, so no signal follows the call's end.
    stopMic();
    emit(normalizer.push({ type: "session-ended" }));
    closing = live;
    drop(live);
    state = "ended";
    tell({ state: "ended", status: line, speaking: false });
    report("state", { state: "ended", reason: event.reason ?? null, endReason: event.endReason ?? null, ...why(event) });
    // `disconnect()` sends `session.close` itself, then leaves the room. After an end the service made, it is a no-op.
    return Promise.resolve()
      .then(() => live.disconnect())
      .catch(() => {})
      .then(() => {
        if (closing === live) closing = null;
      });
  }

  /** One lifecycle or media event from the SDK. */
  function changed(live, event) {
    tellPanel(event);
    // With the developer panel asked for, the server's log gets how far a call's start came: the room's state
    // and each step of her picture arriving. Not the events that repeat for as long as a call lasts.
    if (panelAsked && typeof event?.type === "string" && !QUIET_EVENTS.includes(event.type)) {
      report("sdk", { type: event.type, ...(event.state === undefined ? {} : { state: event.state }) });
    }
    switch (event?.type) {
      case "state-changed":
        if (event.state === "connected") {
          goLive(live);
          // The room is back after a drop: results that did not go while it was away go now, and so do the
          // lines she is owed.
          if (state === "live" && stranded()) void resend();
          if (state === "live") tellOwed();
        } else if ((event.state === "disconnected" || event.state === "failed") && state === "live") {
          // A call can drop with no word of an ending: a live call that is disconnected, or has failed, is over.
          void over({ reason: "ended" });
        }
        break;
      case "avatar-preparing":
      case "avatar-connected":
      case "queue-changed":
        if (state === "connecting") tell({ status: waiting(event) });
        // Her tracks may be here now.
        else if (state === "live" && event.type === "avatar-connected") tryMic();
        break;
      case "avatar-ready":
        void Promise.resolve()
          .then(() => audio?.play?.())
          .catch(() => {});
        if (state === "live") tryMic();
        break;
      case "avatar-presented":
        presented = true;
        openIfDue();
        break;
      case "tracks-changed":
      case "microphone-changed":
        if (state === "live") tryMic();
        break;
      case "speaking-changed":
        if (event.participant === "user" && !mic && !isMuted()) voice(Boolean(event.isSpeaking));
        break;
      case "mic-silent-changed":
        caution("mic", event.silent ? "Your microphone is on but silent. Check it's the right one." : "");
        break;
      case "network-changed":
        caution(
          "network",
          event.quality === "lost" ? "Your connection dropped. Trying to get it back…" : event.quality === "poor" ? `Your connection is weak, so ${NAME} may cut out.` : "",
        );
        break;
      case "time-remaining":
        // Said as something wrong with the call, so it shows over what she is doing; and once, since the time
        // left is told again every few seconds.
        if (state !== "live") break;
        if (event.secondsRemaining > 60) caution("time", "");
        else if (!cautions.has("time")) caution("time", "Less than a minute left in this call.");
        break;
      case "session-ended":
        // A call that ends before it was live never started: that is a start that failed, not an ending.
        if (state === "live") {
          void over(event);
        } else if (state === "connecting") {
          console.warn("[workroom] the call could not start:", event.reason, event.message ?? "", event.error ?? "");
          fail(live, connectProblem({ error: event.error, refused: event.reason === "refused" }));
        }
        break;
      default:
        break;
    }
  }

  /** Asks this server for a session: `{token, expires_at, host, backend, interface}`. */
  async function mint() {
    const response = await fetchImpl(SESSION_ROUTE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endUserId: visitor(storage ?? globalThis.localStorage) }),
    });
    const minted = await response.json().catch(() => ({}));
    if (!response.ok || typeof minted.token !== "string") throw Object.assign(new Error("the server gave no session"), { status: response.status });
    return minted;
  }

  // Mounted before any call is asked for, so the panel is on the page during and after a start that fails.
  if (panelAsked && hub.mounted === null) {
    hub.mounted = Promise.resolve()
      .then(() => openPanel(dev, { serverLog: DEBUG_ROUTE }))
      .catch((error) => console.warn("[workroom] the developer panel did not open:", error?.message ?? error));
  }
  const panelReady = hub.mounted ?? Promise.resolve();

  async function start() {
    if (state === "connecting" || state === "live") return;
    const mine = (run += 1);
    state = "connecting";
    caption = "";
    tell({ state: "connecting", caption: "", heard: "", speaking: false });
    await panelReady;

    // The microphone first: one the browser will not open is known before a token is minted for the call.
    try {
      await microphone();
    } catch (error) {
      if (mine !== run) return;
      console.warn("[workroom] the microphone did not open:", error?.reason ?? error?.message ?? error);
      fail(null, connectProblem({ error }));
      return;
    }
    // The person cancelled while the browser asked.
    if (mine !== run) return;

    let minted;
    try {
      minted = await mint();
    } catch (error) {
      if (mine !== run) return;
      console.warn("[workroom] the server gave no session:", error?.status ?? error?.message ?? error);
      fail(null, mintProblem(Number(error?.status) || 0));
      return;
    }
    // The person cancelled while the server was minting: the token is left unspent.
    if (mine !== run) return;

    let live;
    try {
      // The media helper first: it carries what an older browser lacks and the SDK calls while connecting.
      media ??= await createMedia({
        // A getter: the tracks appear later, and the SDK's own getter throws before the call is connected.
        getAvatar: () => conversation?.avatar,
        isConnected: () => conversation?.state === "connected",
        video,
        audio,
        // The helper names what is missing in its own words: "her picture", "her voice".
        onMissing: (missing) => {
          const what = [].concat(missing).join(" and ");
          caution("media", `${what.charAt(0).toUpperCase()}${what.slice(1)} never arrived. End the call and start again.`);
        },
      });
      live = await createConversation({
        // A function, not a token: the SDK calls it as the conversation starts.
        token: async () => minted.token,
        // The SDK defaults to production, and a token is only good where it was minted.
        ...(minted.host ? { host: minted.host } : {}),
        // The camera is never published.
        mediaDevices: { cameraEnabled: false },
      });
    } catch (error) {
      if (mine !== run) return;
      console.warn("[workroom] the call could not be made:", error?.message ?? error);
      fail(null, "Couldn't start. Try again.");
      return;
    }
    if (mine !== run) return;

    conversation = live;
    hub.use((callId, output) => live.sendToolResult(callId, output));
    // The canvas changing under the person's own hands is something she cannot see: she is told as they next speak.
    const stopHand = desk.on("hand", (edit) => {
      noteDue = true;
      // Work of hers that they took back is told at once: the task's last word on it may still be that it was made.
      if (Array.isArray(edit?.ended) && edit.ended.length > 0) void quiet(TAKEN_LINE, "taken");
    });
    // Her own stop ends the work handed off before it, where a hold only keeps it waiting. With a task
    // handed off since, there is work that goes on.
    const stopStep = desk.on("step", (step) => {
      if (step?.tool !== "canvas_stop" || !step.ok) return;
      const at = handedOff.indexOf(step.task);
      stopped = at < 0 || at === handedOff.length - 1;
    });
    stopDesk = () => {
      stopHand();
      stopStep();
    };
    normalizer = createNormalizer({ now });
    started = false;
    presented = false;
    opened = false;
    held = false;
    heldAs = null;
    heldWhy = "";
    heldTold = false;
    stopped = false;
    handedOff = [];
    leaving = false;
    resumedOwed = null;
    noteDue = false;
    noteOwed = false;
    voiced = false;
    heardFresh = false;
    askOwed = false;
    asks = 0;
    instructed = false;
    open.clear();
    steps.clear();
    // Nothing of a mark, or of the row it stood in, is carried from the call before.
    row = createHeard({ show: tell, now, front: () => desk.front?.() });
    remarking = false;
    wordsAt = -Infinity;
    remarkAt = -Infinity;
    voiceBeganAt = -Infinity;
    voiceEndedAt = -Infinity;
    typedAt = -Infinity;
    handedAt = -Infinity;
    marked = null;
    markDue = null;
    lastTold = null;
    meant = null;
    markOf.clear();

    // Subscribed before connect(), so `session.started` is heard.
    live.onInterfaceEvent((event) => (conversation === live || closing === live) && hear(live, event));
    live.onToolCall((call) => conversation === live && called(live, call));
    live.onChange((event) => conversation === live && changed(live, event));
    media.reset?.();
    stopMedia = media.listenTo(live);

    try {
      await live.connect();
    } catch (error) {
      // A start that was cancelled, or that the session itself reported as refused, has been dealt with.
      if (conversation !== live || state !== "connecting") return;
      console.warn("[workroom] the call could not start:", error?.name ?? "", error?.message ?? error);
      fail(live, connectProblem({ error }));
      return;
    }
    if (live.state === "connected") goLive(live);
  }

  async function end() {
    run += 1;
    if (state === "live") {
      await over({ reason: "hung-up" });
      return;
    }
    if (state !== "connecting") return;
    // A start that was cancelled is not a call that ended: the page goes back to how it rested.
    const live = conversation;
    if (live) drop(live);
    state = "idle";
    tell({ state: "idle", speaking: false });
    try {
      await live?.disconnect();
    } catch {
      // Already gone.
    }
  }

  function say(text) {
    const typed = String(text ?? "").trim().slice(0, RESULT_MAX);
    if (typed === "") return;
    if (!canSend()) {
      // Once it is known that she never joined, that is the line that stands.
      if (!cautions.has("join")) caution("say", `${NAME} can't take typed words yet. Try again in a moment.`);
      return;
    }
    caution("say", "");
    // Typed words are not echoed in the session's transcript, so the page shows them itself. A typed line is a
    // remark of its own.
    heardFresh = true;
    const at = now();
    remarkBegins(at);
    row.words(typed);
    report("say", { text: typed });
    void (async () => {
      await withTheirWords();
      const went = await send({ type: "response.item.create", item: { type: "message", role: "user", content: typed } }, "typed");
      if (went === null) {
        caution("say", `That didn't reach ${NAME}. Try again.`);
        return;
      }
      // The line reached her: a mark made within a moment of it was made with these words.
      typedAt = at;
      // Her answer to these words is asked for afresh, whatever was owed for the words before them.
      cancel(askTimer);
      askTimer = null;
      asks = 0;
      instructed = false;
      ask();
    })();
  }

  /** Runs one step of telling her about a hold, after the steps before it. */
  function inOrder(step) {
    lines = lines.then(step).catch((error) => console.warn("[workroom] a line about the work did not go:", error?.message ?? error));
  }

  /**
   * Tells her the work is held, and how. When the line does not go, it is owed until the room is back.
   *
   * @param {boolean} began the hold is new: the line she says when work stands still is turned off first
   * @param {string} why the page's reason, in the words it showed the person
   * @param {string | null} as what took the work
   */
  async function tellHeld(began, why, as) {
    // An empty line turns off the line she says when work stands still for a few seconds.
    if (began) await quiet("", "wait-line");
    const went = (await quiet(heldLine(why, as, { stopped }), "held")) !== null;
    // A hold that ended, or changed hands, while this line was on its way has its own line.
    if (held && heldAs === as) heldTold = went;
  }

  /**
   * Tells her a hold is over, and what became of the work. When the line does not go, it is owed until the
   * room is back, unless the work is held again by then.
   *
   * @param {{stopped: boolean, goes: boolean, gone: boolean}} how as `resumedLine` takes it
   */
  async function tellResumed(how) {
    resumedOwed = null;
    const went = (await quiet(resumedLine(how), "resumed")) !== null;
    if (!went && !held && canSend()) resumedOwed = how;
  }

  /**
   * Sends the lines that did not go while the room could not send: the newest word on the hold, and how the
   * canvas stands. A line that a later one made untrue is not among them.
   */
  function tellOwed() {
    if (held ? !heldTold : resumedOwed !== null) {
      inOrder(async () => {
        if (!canSend()) return;
        if (held && !heldTold) await tellHeld(true, heldWhy, heldAs);
        else if (!held && resumedOwed !== null) await tellResumed(resumedOwed);
      });
    }
    if (noteOwed) {
      noteDue = true;
      void sendNoteIfDue();
    }
  }

  /** The page's word that the work is held, and by what, or that the hold is over: she is told in a quiet line. */
  function hold(on, why, kind, after) {
    // A call that is ending or over is told nothing: its work ended with it.
    if (state !== "live" || leaving) return;
    const next = Boolean(on);
    const as = next && typeof kind === "string" ? kind : null;
    if (next === held && as === heldAs) return;
    const began = next && !held;
    held = next;
    heldAs = as;
    if (next) {
      heldWhy = String(why ?? "");
      heldTold = false;
      // Held again: that the hold before this one is over is not what she is owed.
      resumedOwed = null;
    }
    report("hold", { held, as, why: String(why ?? "") });
    // With the hold over, its results go back, and she can be asked to answer typed words again.
    if (!next) caution("say", "");
    inOrder(async () => {
      if (!canSend()) return;
      if (next) {
        await tellHeld(began, why, as);
        // An answer to typed words that waited on results will not come while they are held.
        if (began && held && askOwed) instruct();
      } else {
        // Work her own stop ended does not go on with the hold's end, and she is told so once. Otherwise she
        // is told what became of the work as the page has it: going on, replaced, ended.
        const ended = stopped;
        stopped = false;
        await tellResumed({ stopped: ended, goes: after?.goes !== false, gone: Boolean(after?.gone) });
      }
    });
  }

  /** The page's word that held work has sat in silence a while: she is told she may ask once, then asked to speak. */
  function nudge(why) {
    if (state !== "live" || !canSend()) return;
    report("nudge", { why: String(why ?? "") });
    inOrder(async () => {
      const went = await quiet(nudgeLine({ stopped }), "nudge-line");
      // She is asked to speak only when no tool result is owed: until then the session refuses the request.
      if (went === null || owing()) return;
      await send({ type: "response.create" }, "nudge");
    });
  }

  async function mute(on) {
    const live = conversation;
    if (!live || state !== "live") return false;
    try {
      if (on) await live.user.muteAudio();
      else await live.user.unmuteAudio();
    } catch (error) {
      console.warn("[workroom] the microphone did not change:", error?.message ?? error);
    }
    report("mute", { muted: isMuted() });
    return isMuted();
  }

  return { kind: "live", start, end, say, hold, nudge, mark, state: () => state, mute, dev };
}
