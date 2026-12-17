/**
 * The brain: a Claude model on the Claude API.
 *
 * This is the one file that imports the Anthropic SDK. It fixes the request
 * for a thread, runs a turn, keeps the thread's history, and turns the API's
 * errors into words the page may show. Outside any thread it runs the turn
 * that draws a project's map. It holds no project of its own: the code and
 * the maps of a turn are its thread's, and a drawing is handed the maps it
 * is for.
 */
import Anthropic from "@anthropic-ai/sdk";

import { DEFAULT_EFFORT, userTurn } from "./ask.js";
import { drawing, instructions } from "./instructions.js";
import { titleOf, wantedOf } from "./make/title.js";
import { makingTurn } from "./make/turn.js";
import { briefing } from "./map.js";
import { importLines } from "./scan.js";
import { settingsHint } from "./settings.js";
import { DRAWING_TOOLS, createTools, listing, toolsFor, untold } from "./tools.js";
import { TurnError, runTurn } from "./turn.js";

/** The models a server may think with, each with the name the page shows for it. */
export const MODELS = Object.freeze({
  "claude-fable-5-2": "Claude Fable 5.2",
  "claude-opus-5-5": "Claude Opus 5.5",
});
/** The model a server thinks with unless it is told another. */
export const MODEL = "claude-fable-5-2";
export const LABEL = MODELS[MODEL];
/**
 * The speeds a server may ask the model for: `fast` is the same model writing its answer sooner, at twice
 * the price of each token; `standard` is neither. A turn asked for in fast mode goes on at standard speed
 * when fast mode has no room for it (`turn.js`).
 */
export const SPEEDS = Object.freeze(["fast", "standard"]);
/** The speed a server asks for unless it is told another. */
export const SPEED = "fast";
/** Words that ask something rather than wish for it: a turn cut before it wrote keeps none of them as next. */
const QUESTION = /\?\s*$/u;

/** Lets another model take a request the model's safety classifiers declined. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** A turn that could not run, said in words the page may show. */
export class ThinkError extends Error {
  /** @param {string} code a short name for the page's own handling */
  constructor(code, message) {
    super(message);
    this.name = "ThinkError";
    this.code = code;
  }
}

/** Whether this process has credentials for the Claude API. */
export function hasCredentials(env = process.env) {
  return Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE);
}

/** The API's error as a `ThinkError`. The API's own words stay in the server's log. */
function explain(error, log) {
  if (error instanceof ThinkError) return error;
  if (error instanceof TurnError) {
    return new ThinkError(error.code, error.code === "cut_off" ? "The answer was too long to finish." : "The model could not finish this one.");
  }
  if (error instanceof Anthropic.APIUserAbortError) return new ThinkError("stopped", "Stopped.");
  if (error instanceof Anthropic.APIError) {
    log?.error?.(`the Claude API answered ${error.status ?? "no status"} (request ${error.requestID ?? "unknown"}): ${error.message}`);
  } else {
    log?.error?.(`the turn failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ThinkError("key", "This server's Anthropic key was refused.");
  }
  if (error instanceof Anthropic.RateLimitError) return new ThinkError("busy", "The model is at its rate limit. Try again in a moment.");
  if (error instanceof Anthropic.NotFoundError) return new ThinkError("model", "This Anthropic key cannot use the model.");
  if (error instanceof Anthropic.BadRequestError) return new ThinkError("request", "The model refused the request as sent. The server's log says why.");
  if (error instanceof Anthropic.APIConnectionError) return new ThinkError("network", "The server could not reach the Claude API.");
  if (error instanceof Anthropic.APIError) return new ThinkError("upstream", "The Claude API had a problem. Try again.");
  return new ThinkError("failed", "Something went wrong while thinking.");
}

/**
 * How a making turn's change ended, and its title from the person's words (`make/title.js`).
 *
 * @returns {{how: "written"|"held"|"cut"|"stopped"|"declined", title: string, why?: string, asked: import("./make/account.js").Asked}}
 */
function changeEnd({ bench, turn, thrown, cut, ask, place, wish = "" }) {
  const title = titleOf(ask.lines, place.mark.name, wish);
  // What the turn was asked, for the change's account: the person's words, their pick, or the page's go-ahead.
  const asked = { words: ask.lines.filter((line) => line.who === "person").map((line) => line.text), pick: ask.pick?.part ?? null, whole: ask.go !== undefined };
  if (turn?.refusal !== undefined && turn) return { how: "declined", title, asked };
  if (bench.stopping) return { how: "stopped", title, asked };
  if (bench.holding) return { how: "held", title, asked };
  if (thrown || turn?.cause) return { how: "cut", title, why: cut ? "ended" : "error", asked };
  return { how: "written", title, asked };
}

/**
 * What the code is, for a thread's first turn: its name, its files and, after them, where it looks to keep its
 * settings (`settings.js`), when anything does. The turn that draws the map is given the files alone.
 *
 * @param {ReturnType<import("./workspace.js").createShelf>} shelf
 * @param {{settings?: boolean}} [options]
 */
export async function overviewOf(shelf, { settings = true } = {}) {
  const files = await shelf.files();
  const overview = `The code is the project "${shelf.name}", ${files.length} files:\n${listing(files)}`;
  const hint = settings ? settingsHint(files) : "";
  return hint ? `${overview}\n\n${hint}` : overview;
}

/**
 * The question as the thread can read it: a row of a pull request the board opened at a head the thread has not
 * pinned is no row of the thread's change, so the turn says the board's is newer instead; a row of another pull
 * request than the thread's, that the board has that one open.
 *
 * @param {import("./ask.js").Ask} ask
 * @param {import("./threads.js").Pulls|null} pulled
 * @returns {import("./ask.js").Ask}
 */
function pinnedAsk(ask, pulled) {
  const { showing } = ask;
  if (showing?.kind !== "change" || showing.head === undefined) return ask;
  const open = pulled?.open ?? null;
  if (!open || (open.number === showing.number && open.pin.head === showing.head)) return ask;
  return { ...ask, showing: { kind: open.number === showing.number ? "newer" : "other", number: showing.number } };
}

/**
 * @param {object} [options]
 * @param {Anthropic} [options.client] reads its credentials from the environment
 * @param {string} [options.model] one of `MODELS`
 * @param {number} [options.maxTokens] the most one request may write, thinking included
 * @param {"fast"|"standard"} [options.speed] one of `SPEEDS`
 * @param {boolean} [options.fallbacks] whether a declined request may be answered by another model
 * @param {{error?: Function}} [options.log]
 * @param {object|null} [options.pulls] the server's pull requests (`pr/pulls.js`): a thread of them opens and reads one
 *   through it
 */
export function createFable({ client = new Anthropic(), model = MODEL, maxTokens = 32_000, speed = SPEED, fallbacks = true, log = console, pulls = null } = {}) {
  const label = MODELS[model];
  if (!label) throw new Error(`This server knows no model named "${model}". It can think with: ${Object.keys(MODELS).join(", ")}.`);
  if (!SPEEDS.includes(speed)) throw new Error(`This server knows no speed named "${speed}". The model runs at: ${SPEEDS.join(", ")}.`);
  /** Says once, in the server's log, that a turn left fast mode, and why. */
  const slowedFor = (turn) => {
    if (turn.slowed) log?.error?.(`fast mode had no room for a request (the Claude API answered ${turn.slowed.status ?? "no status"}): the turn went on at standard speed`);
  };
  /** A request's fields that are the same whoever asks: every one but the system prompt, the tools and the messages. */
  const requestFor = (effort) => ({
    model,
    max_tokens: maxTokens,
    // The summary is what the page's trace shows; the reasoning itself is never returned.
    thinking: { type: "adaptive", display: "summarized" },
    output_config: { effort },
    cache_control: { type: "ephemeral" },
    ...(speed === "fast" ? { speed } : {}),
    ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: "default" } : {}),
  });
  const isApiError = (error) => error instanceof Anthropic.APIError;

  return {
    live: true,
    model,
    label,
    speed,
    /**
     * Answer `ask` on `thread`, and keep the turn in the thread's history.
     *
     * @param {object} options
     * @param {import("./threads.js").Thread} options.thread
     * @param {import("./ask.js").Ask} options.ask
     * @param {(event: object) => void} options.emit
     * @param {AbortSignal} [options.signal]
     * @returns {Promise<import("./turn.js").Turn>}
     */
    async think({ thread, ask, emit, signal }) {
      // A call on the page for something new has a request of its own: the builder's instructions and tools.
      if (thread.making) return this.make({ thread, ask, emit, signal });
      // A dropped text file joins the code, so a walkthrough can stop in it.
      const paths = new Map();
      for (const attachment of ask.attachments) {
        if (attachment.kind === "text") paths.set(attachment, thread.shelf.add(attachment.name, attachment.text));
      }
      // The map is for a thread whose page shows it, in a project that keeps one. The thread's tools and its
      // system prompt are made for that, and are the same on every turn.
      const threadMaps = thread.maps;
      const shows = { map: threadMaps !== null };
      // A thread's first turn says what the code is and what map it has, drawn or sketched. What was sent before
      // can only be sent again as it was, so a map drawn after that is told where the thread goes on: at the
      // head of its next turn, or with a tool's result when it is drawn while a turn runs.
      const first = thread.messages.length === 0;
      const overview = first ? await overviewOf(thread.shelf) : "";
      const known = thread.board.map;
      const standing = !threadMaps ? null : first ? await threadMaps.standing() : await untold(threadMaps, thread.board);
      if (standing?.drawn) thread.board.map = standing.map;
      // A thread of pull requests is told so in its first turn, and of the one open on its page.
      const pulled = thread.pulls ?? null;
      // What the turn opens and reads of a pull request is kept only with the turn's messages: a turn that is not kept
      // leaves the thread knowing what it knew.
      const held = pulled?.keep() ?? null;
      const forget = () => {
        thread.board.map = known;
        if (pulled) pulled.putBack(held);
      };
      const told = { overview, standing, paths, ...(first && pulled ? { pulls: { start: pulled.start } } : {}) };
      const user = { role: "user", content: userTurn(pinnedAsk(ask, pulled), thread.persona.name, told) };
      const request = { ...requestFor(ask.effort), system: instructions(thread.persona.name, shows, { pulls: Boolean(pulled) }), tools: toolsFor(shows, Boolean(pulled)) };
      let turn;
      try {
        turn = await runTurn({
          client,
          isApiError,
          request,
          messages: [...thread.messages, user],
          use: createTools({ shelf: thread.shelf, board: thread.board, emit, maps: threadMaps, by: label, signal, ...(pulled ? { pull: pulled, pulls, project: thread.project } : {}) }),
          emit,
          signal,
        });
      } catch (error) {
        // Nothing of the turn is kept, so the thread knows no more of the map, or of a pull request, than it did.
        forget();
        throw explain(error, log);
      }
      if (turn.cause) explain(turn.cause, log);
      slowedFor(turn);
      // A declined request leaves no trace: nothing came back to keep.
      if (turn.refusal === undefined) thread.messages.push(user, ...turn.added);
      else forget();
      return turn;
    },
    /**
     * Answer `ask` on a making thread (`make/turn.js`), and keep the turn in the thread's history. Nothing is
     * read and nothing is written: the sketch, the brief, a decision and the plan go to the page.
     *
     * @param {object} options
     * @param {import("./threads.js").Thread} options.thread a thread opened by `threads.make`
     * @param {import("./ask.js").Ask} options.ask
     * @param {(event: object) => void} options.emit
     * @param {AbortSignal} [options.signal]
     * @returns {Promise<import("./turn.js").Turn>}
     */
    async make({ thread, ask, emit, signal }) {
      // On a started project the turn takes the project's bench first, waiting for a turn of another thread, and
      // a stop or a hold the person asks for ends it there (`make/change.js`).
      const ending = new AbortController();
      const end = () => ending.abort();
      if (signal?.aborted) end();
      else signal?.addEventListener("abort", end, { once: true });
      const place = thread.site.place;
      const bench = place ? await place.bench.enter({ thread: thread.id, emit, abort: end, signal: ending.signal }) : null;
      let turn;
      let thrown;
      try {
        const made = await makingTurn({ thread, ask, emit, bench });
        const request = { ...requestFor(ask.effort), system: made.system, tools: made.tools };
        turn = await runTurn({ client, isApiError, request, messages: [...thread.messages, made.user], use: made.use, emit: made.emit, signal: ending.signal });
        if (turn.refusal === undefined) thread.messages.push(made.user, ...turn.added);
      } catch (error) {
        thrown = error;
      } finally {
        if (bench) {
          const how = changeEnd({ bench, turn, thrown, cut: signal?.aborted === true, ask, place, wish: thread.making?.wish?.() ?? "" });
          const ended = await bench.end(how);
          // A stopped turn keeps nothing, and neither does one held before it wrote: the thread's next turn is told.
          if (how.how === "stopped" || (how.how === "held" && !ended)) thread.site.stopped();
          // A change the call's end cut off before anything of it was kept: what was asked is kept as next, in the
          // person's words, so the next call opens with it. One cut before it wrote (while the model read or thought)
          // is such a change when it was asked as one: in the small leave, or begun by a card's answer; a question
          // asked there is not a wish.
          const wish = thread.making?.wish?.() ?? "";
          const begun = ended?.type === "change" && ended.step === null;
          const unbegun = ended === null && (ask.leave === "small" || wish !== "");
          if (how.how === "cut" && how.why === "ended" && (begun || unbegun)) {
            const words = wantedOf(ask.lines, wish);
            if (words && (begun || !QUESTION.test(words))) await place.record.take({ type: "brief", kind: "next", quote: words, ended: true }, thread.persona.name).catch(() => false);
          }
        }
      }
      // A turn the person stopped or held, here, is stopped, whatever the request it was in said as it went.
      if (thrown) throw ending.signal.aborted && !signal?.aborted ? new ThinkError("stopped", "Stopped.") : explain(thrown, log);
      if (turn.cause) explain(turn.cause, log);
      slowedFor(turn);
      return turn;
    },
    /**
     * Draw a project's map, outside any conversation: one turn of its own, with the code to read and the
     * map to draw and nothing else, of which nothing is kept but the map.
     *
     * @param {object} options
     * @param {ReturnType<import("./maps.js").createMaps>|null} [options.maps] the maps of the project to draw:
     *   the drawing reads their code, and is kept there
     * @param {(event: object) => void} options.emit
     * @param {AbortSignal} [options.signal]
     * @param {string} [options.effort]
     * @returns {Promise<import("./turn.js").Turn>}
     */
    async draw({ maps = null, emit, signal, effort = DEFAULT_EFFORT }) {
      if (!maps) throw new ThinkError("failed", "This server keeps no map.");
      const standing = await maps.standing();
      const told = [await overviewOf(maps.code, { settings: false }), briefing(standing), importLines(await maps.scan()), "Draw the project's map now."];
      const request = { ...requestFor(effort), system: drawing(), tools: DRAWING_TOOLS };
      // The turn has no board: all it keeps there is the map it was just told of.
      const board = { walks: new Map(), put: () => 1, map: standing.drawn ? standing.map : null };
      let turn;
      try {
        turn = await runTurn({
          client,
          isApiError,
          request,
          messages: [{ role: "user", content: [{ type: "text", text: told.join("\n\n") }] }],
          use: createTools({ shelf: maps.code, board, emit, maps, by: label, signal }),
          emit,
          signal,
        });
      } catch (error) {
        throw explain(error, log);
      }
      if (turn.cause) explain(turn.cause, log);
      slowedFor(turn);
      return turn;
    },
  };
}
