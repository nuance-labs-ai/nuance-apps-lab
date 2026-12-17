/**
 * What the model may call in a call on the page for something new: the
 * sketch, the brief, a decision, the plan and what it settled. None writes
 * anything, and none reads a project: there is none yet.
 *
 * The list is frozen and always sent whole and in this order, as a thread's
 * tools are (`../tools.js`). The sketch is called `show`, so it streams to
 * the page as a piece does (`../turn.js`): the board is told it is being
 * made, and its name, before the page is whole.
 */
import { READING_TOOLS, SHOW } from "../tools.js";

export const BRIEF = "brief";
export const DECIDE = "decide";
export const PLAN = "plan";
export const SETTLE = "settle";

/** The longest sketch, in characters: as long as a piece may be. */
export const SKETCH_MAX = 400_000;
/** The name for now: what a project's folder may be called (small letters, digits and dashes, 40 at most). */
export const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Seven digits in a row are a phone number to the voice platform, dashes between or not. */
const PHONE = /(?:\d-?){7}/;

/**
 * The plain ways a sketch would fetch, send, frame or lead away, refused so the model is told at once and draws
 * it again. A hint, not the guard: words are easy to get around, and what holds a sketch in is its frame's own
 * policy and the page's watch on it (`src/frame.js`, `src/make/view.js`).
 */
const REACHES = [
  /\bfetch\s*\(/i,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bsendBeacon\b/,
  /\bwindow\.open\s*\(/,
  /<form\b/i,
  /<i?frame\b/i,
  /<(?:object|embed)\b/i,
  /<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh/i,
  /\blocation\s*(?:\.\s*(?:href|assign|replace)\b|=[^=])/,
  /\b(?:src|href|action|srcset|poster|data)\s*=\s*["']?\s*(?:https?:)?\/\//i,
  /\burl\(\s*["']?\s*(?:https?:)?\/\//i,
  /@import\b/i,
];
/** The marks a sketch gives each thing the person sees: `data-part="the-chart"`. */
const PART = /\bdata-part\s*=\s*["']([a-z0-9][a-z0-9-]{0,39})["']/g;

const frozen = (value) => {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
};

const SKETCH_TOOL = {
  name: SHOW,
  description:
    "Put a sketch of what the person wants on the board, at its Page: one whole HTML page, drawn as it would look, marked 'nothing written'. " +
    "Nothing is saved anywhere; the person judges it by looking. Draw it with made-up but plausible content, never placeholders. " +
    "Mark each thing the person will see with data-part=\"<id>\" (small letters and dashes, like 'the-chart') and data-label=\"<a few words>\": " +
    "those are the things of the plan. The page fetches nothing, loads nothing from the web, has no forms and no frames, and leads nowhere. " +
    "To change the sketch, call this again with the whole new page. Write the fields in the order listed, content last.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "A name for now, from the person's words: small letters, digits and dashes, like 'tide-times'." },
      content: { type: "string", description: "The whole page, with its CSS and any script inline." },
    },
    required: ["title", "content"],
  },
};

const BRIEF_TOOL = {
  name: BRIEF,
  description:
    "Keep one line of the brief on the board, in the person's own words: what it is (what), who it is for (for), what must never happen " +
    "or what it must not be (limits), something they want later (later), the wish they chose to leave for the next call (next), or a choice " +
    "they made in a sentence of their own where no decision stands (decided). The quote must be words the person said in this call, as they said them; " +
    "a quote that is not is refused. A new line of what, for, limits or next replaces the old one; the project keeps the old words too.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["what", "for", "limits", "later", "next", "decided"] },
      quote: { type: "string", description: "The person's own words, a few of them, as they said them." },
      strikes: { type: "string", description: "Only with decided: the line you settled that their choice overrules, as the board shows it." },
    },
    required: ["kind", "quote"],
  },
};

const DECIDE_TOOL = {
  name: DECIDE,
  description:
    "Put a decision that is the person's on the board, as two or three numbered cards with your pick marked. Only a fork that changes who it serves or what they see " +
    "and costs more than a minute to change later; that needs something from them (a file, a key, money, an account, people's data); that reopens " +
    "something they decided; or that takes longer than they asked. Where the data comes from always is one. Anything else is yours: settle it. " +
    "One decision stands at a time: another is refused until the person answers. The person answers by number or name, or says you decide; " +
    "the page then tells you in typed words. When they answer in a sentence of their own instead, call this again with the same topic, " +
    "chosen and their words as quote. Something they want that cannot be built here is not a card: it is notHere, with why, and their word for it.",
  input_schema: {
    type: "object",
    properties: {
      topic: { type: "string", description: "What is to be decided, in a few plain words: 'where the times come from'." },
      options: {
        type: "array",
        description: "Two or three options, in the order you would say them.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Two to four words the person can say: 'Worked out here'." },
            gets: { type: "string", description: "What the person gets with it, in a short line." },
            costs: { type: "string", description: "What it costs them or leaves out, in a short line." },
            back: { type: "integer", description: "For going back to a step the person asked for in words (named, or \"undo that\", \"go back two steps\"): the step's number, as the board lists the steps. The page goes back itself when this card is chosen." },
          },
          required: ["name", "gets", "costs"],
        },
      },
      pick: { type: "integer", description: "The number of the option you would take, from 1." },
      notHere: {
        type: "object",
        description: "Something the person asked for that cannot be built here: shown as a line under the cards.",
        properties: { thing: { type: "string" }, why: { type: "string" }, word: { type: "string", description: "The person's own word for it." } },
        required: ["thing", "why", "word"],
      },
      chosen: { type: "integer", description: "Only to record an answer the person gave in a sentence: the option's number." },
      quote: { type: "string", description: "With chosen: the person's own words for their choice." },
    },
    required: ["topic"],
  },
};

const PLAN_TOOL = {
  name: PLAN,
  description:
    "Put the plan on the board: the things the person will have, which are the sketch's marked parts, in two areas: what they see (see) and what it knows " +
    "or works out (knows). Each with what it shows, in the person's words; never a file's name. With it, what waits for later, and roughly how many " +
    "minutes building it would take. Below it the board shows a card with Build it. Not while a decision stands.",
  input_schema: {
    type: "object",
    properties: {
      things: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "The data-part the sketch marks it with." },
            name: { type: "string", description: "What the person calls it: 'The chart'." },
            says: { type: "string", description: "What it shows or does, in a short line." },
            area: { type: "string", enum: ["see", "knows"] },
          },
          required: ["id", "name", "says", "area"],
        },
      },
      later: { type: "array", items: { type: "string" }, description: "What waits for later, in the person's words where they gave them." },
      settled: { type: "array", items: { type: "string" }, description: "Choices of yours the person should see before anything is built: '24-hour clock'." },
      minutes: { type: "integer", description: "About how long building it would take, in minutes." },
    },
    required: ["things", "minutes"],
  },
};

const SETTLE_TOOL = {
  name: SETTLE,
  description: "Add one choice you settled yourself to the plan's card, under 'Mira settled · say if not', where the person sees it before anything is built.",
  input_schema: {
    type: "object",
    properties: { what: { type: "string", description: "The choice, in a few words: 'heights in metres'." }, seen: { type: "boolean" } },
    required: ["what"],
  },
};

/** The tools that neither read nor write: the sketch, the brief, a decision, the plan and settle. */
export const MAKE_TOOLS = frozen([SKETCH_TOOL, BRIEF_TOOL, DECIDE_TOOL, PLAN_TOOL, SETTLE_TOOL]);

export const WRITE_FILE = "write_file";
export const EDIT_FILE = "edit_file";
export const MOVE_FILE = "move_file";
export const DELETE_FILE = "delete_file";
export const REPORT = "report";
/** The tools that write in the project, whose input is drawn as it arrives (`../turn.js`). */
export const WRITING = Object.freeze([WRITE_FILE, EDIT_FILE, MOVE_FILE, DELETE_FILE]);

const THINGS_FIELD = {
  type: "array",
  items: { type: "string" },
  description: "The ids of the plan's things this file builds (their data-part), so the board shows each being built. Leave out for a file that builds none.",
};

const WRITE_TOOL = {
  name: WRITE_FILE,
  description:
    "Write a whole file of the project: make it, with the folders on its way, or replace all of it. A file that is there already must be read first " +
    "(read_file), or changed in part with edit_file. Plain text only: the page and its styles, scripts and data. Nothing is written until the person " +
    "has said to build it. Write the fields in the order listed, text last.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "From the project's top, like 'index.html' or 'parts/chart.js'." },
      things: THINGS_FIELD,
      text: { type: "string", description: "The whole file." },
    },
    required: ["path", "text"],
  },
};

const EDIT_TOOL = {
  name: EDIT_FILE,
  description:
    "Change part of a file of the project: old must stand in it exactly once, as read_file showed it (without the line numbers), and is replaced by new. " +
    "An empty new takes old out. Read the file first. Write the fields in the order listed.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "The file, from the project's top." },
      things: THINGS_FIELD,
      old: { type: "string", description: "The text to replace, exactly as it stands, with enough of the lines around it to stand once." },
      new: { type: "string", description: "The text to put in its place." },
    },
    required: ["path", "old", "new"],
  },
};

const MOVE_TOOL = {
  name: MOVE_FILE,
  description: "Move or rename one file of the project. Nothing may stand at to. Read the file first.",
  input_schema: {
    type: "object",
    properties: { from: { type: "string" }, to: { type: "string" } },
    required: ["from", "to"],
  },
};

const DELETE_TOOL = {
  name: DELETE_FILE,
  description: "Take one file out of the project, and a folder it leaves empty. It stays in the project's history. Read the file first.",
  input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
};

const LINES = (what) => ({ type: "array", items: { type: "string" }, description: what });

const REPORT_TOOL = {
  name: REPORT,
  description:
    "Put the report of what you built or changed on the board, as a card, before your final message: short lines in the person's words, never a file's name. " +
    "Say only what you wrote; what you did not check is said as not checked.",
  input_schema: {
    type: "object",
    properties: {
      see: LINES("What the person sees now, thing by thing."),
      changed: LINES("What is changed, of what they had."),
      added: LINES("What is new."),
      left: LINES("What you left as it was, that they might have expected changed."),
      notChecked: LINES("What you have not checked, like a phone's screen."),
      need: { type: "string", description: "The one thing you need from the person, if any." },
      reads: {
        type: "array",
        description:
          "For a change of words people read on the page: each place, what it said and what it says now, a few words each, exactly as they stand on the page. " +
          "The server checks each row against what you wrote; a row it does not find there is shown as not found.",
        items: {
          type: "object",
          properties: { where: { type: "string", description: "Where it shows: 'The times, first row'." }, before: { type: "string" }, after: { type: "string" } },
          required: ["where", "before", "after"],
        },
      },
    },
    required: ["see", "changed", "added", "left", "notChecked"],
  },
};

/**
 * The tools of a making thread, which never change while it lasts: those five, the reading tools over its
 * project once there is one, the four that write there, and the report. Whether a write may run is the server's
 * to hold (`writing.js`), not the list's: a thread's tools are fixed as it opens.
 */
export const BUILD_TOOLS = frozen([SKETCH_TOOL, BRIEF_TOOL, DECIDE_TOOL, PLAN_TOOL, SETTLE_TOOL, ...READING_TOOLS, WRITE_TOOL, EDIT_TOOL, MOVE_TOOL, DELETE_TOOL, REPORT_TOOL]);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * A sketch's input, checked: its name for now, its page and the parts it marks; or why it is not one.
 *
 * @param {unknown} input
 * @returns {{ok: true, sketch: {name: string, content: string, parts: string[]}}|{ok: false, why: string}}
 */
export function sketchFrom(input) {
  if (!isObject(input)) return { ok: false, why: "the input is not an object" };
  const { title, content } = input;
  if (typeof title !== "string" || !NAME.test(title.trim()) || PHONE.test(title)) {
    return { ok: false, why: "title is the name for now: small letters, digits and dashes, 40 at most, like tide-times." };
  }
  if (typeof content !== "string" || content.trim() === "") return { ok: false, why: "content is missing" };
  if (content.length > SKETCH_MAX) return { ok: false, why: `content is over ${SKETCH_MAX} characters` };
  if (REACHES.some((pattern) => pattern.test(content))) return { ok: false, why: "A sketch fetches nothing and leads nowhere: draw it with what is in the page." };
  const parts = [...new Set([...content.matchAll(PART)].map((match) => match[1]))];
  if (parts.length === 0) return { ok: false, why: "Mark each thing the person sees with data-part and data-label." };
  return { ok: true, sketch: { name: title.trim(), content, parts } };
}

/** What a sketch is answered once the project's own page stands on the board in its place. */
export const MADE = "The page you built is on the board where a sketch would be, so a sketch would not be seen. Make the change on the page itself, or put what is theirs to decide with decide.";

/**
 * Runs the tools of a making thread.
 *
 * @param {object} options
 * @param {ReturnType<import("./pending.js").createPending>} options.pending the thread's state
 * @param {(event: object) => void} options.emit
 * @param {boolean} [options.made] whether the project keeps files, so that the board shows its page: a sketch is
 *   refused then
 * @returns {(call: {id: string, name: string, input: unknown}) => Promise<object>} runs one call and answers its
 *   `tool_result`; a call that cannot run is answered with an error, never thrown
 */
export function createMakeTools({ pending, emit, made = false }) {
  const failed = (call, content) => ({ type: "tool_result", tool_use_id: call.id, is_error: true, content });
  const answered = (call, content) => ({ type: "tool_result", tool_use_id: call.id, content });

  function run(call) {
    const input = isObject(call.input) ? call.input : {};
    if (call.name === SHOW && made) {
      // The sketch was told to the page as it was written: its draft is void.
      emit({ type: "board", op: "failed", call: call.id, why: MADE });
      return failed(call, JSON.stringify({ error: MADE }));
    }
    if (call.name === SHOW) {
      const checked = sketchFrom(call.input);
      if (!checked.ok) {
        // The sketch was told to the page as it was written: its draft is void.
        emit({ type: "board", op: "failed", call: call.id, why: checked.why });
        return failed(call, JSON.stringify({ error: checked.why }));
      }
      const n = pending.sketch(checked.sketch);
      emit({ type: "sketch", op: "done", call: call.id, n, name: checked.sketch.name, content: checked.sketch.content, parts: checked.sketch.parts });
      return answered(call, `Sketch ${n} is on the board, marked nothing written, with ${checked.sketch.parts.length} marked parts: ${checked.sketch.parts.join(", ")}.`);
    }
    if (call.name === BRIEF) {
      const kept = pending.brief(input.kind, input.quote, input.strikes);
      if (!kept.ok) return failed(call, kept.why);
      emit({ type: "brief", kind: input.kind, quote: input.quote.trim(), ...(typeof input.strikes === "string" ? { strikes: input.strikes.trim() } : {}) });
      return answered(call, `The brief shows ${input.kind}: “${input.quote.trim()}”.`);
    }
    if (call.name === DECIDE) {
      const put = pending.decide(call.input, { kept: made });
      if (!put.ok) return failed(call, put.why);
      const { decision } = put;
      if (put.answered) {
        emit({ type: "decide", op: "chosen", n: decision.chosen, who: "you", quote: decision.quote });
        return answered(call, `Recorded: ${decision.chosen}, ${decision.options[decision.chosen - 1].name}, in the person's words.`);
      }
      emit({ type: "decide", op: "open", topic: decision.topic, options: decision.options, pick: decision.pick, ...(decision.notHere ? { notHere: decision.notHere } : {}) });
      return answered(call, `The decision “${decision.topic}” is on the board with ${decision.options.length} cards, your pick marked. Wait for the person's answer: the page tells you.`);
    }
    if (call.name === PLAN) {
      const put = pending.plan(call.input);
      if (!put.ok) return failed(call, put.why);
      emit({ type: "plan", things: put.plan.things, later: put.plan.later, settled: put.settled, minutes: put.plan.minutes });
      return answered(call, `The plan is on the board with ${put.plan.things.length} things, and the card Build it under the sketch. The page answers "build it" itself and starts the project: say what they will have, and ask "Build it?".`);
    }
    if (call.name === SETTLE) {
      const kept = pending.settle(input.what);
      if (!kept.ok) return failed(call, kept.why);
      emit({ type: "settle", what: input.what.trim() });
      return answered(call, `On the plan's card: ${input.what.trim()}.`);
    }
    return failed(call, `There is no tool named ${call.name}.`);
  }

  return async function use(call) {
    let result;
    try {
      result = run(call);
    } catch (error) {
      result = failed(call, `The tool failed: ${error instanceof Error ? error.message : "unknown error"}.`);
    }
    // A step the page was told had started is told to have ended; the sketch ends as a piece does.
    if (call.name !== SHOW) emit({ type: "tool", id: call.id, name: call.name, state: result.is_error ? "failed" : "done", detail: {} });
    return result;
  };
}
