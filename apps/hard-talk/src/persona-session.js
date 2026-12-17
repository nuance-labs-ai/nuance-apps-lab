/**
 * The one place this page touches a voice backend: her session on Nuance Live,
 * through the SDK itself. `./backend.js` is the seam that mints at this
 * server's `/nuance-live-session` and hands over the SDK's conversation; this
 * file gives the page the one object it reads: connect, end, the session id,
 * her avatar, tool calls and their results, lifecycle changes, and the words
 * of both sides as `talk` (the lines to draw, and the person's turns that the
 * debrief's quotes are checked against). `?demo=1` runs the same object over
 * a scripted conversation shaped like the SDK's.
 */
import { createTranscript } from "@nuance-app-library/live-transcript";

import { createSession } from "./backend.js";
import { createTalk } from "./tools/index.js";
import { asPageChange } from "./ends.js";

export { asPageChange } from "./ends.js";

/** The one backend this page runs on. */
export const BACKEND = "nuance-live";

/** The SDK's public events the demo conversation plays. */
const PUBLIC_EVENTS = ["user.transcript", "user.turn.ended", "agent.text", "agent.turn.started", "agent.turn.ended", "floor"];

/** Voice only: this page never asks for the camera. */
const MEDIA = Object.freeze({ mediaDevices: Object.freeze({ cameraEnabled: false }) });
/** Her over the key green, for the page to set in her office (`backdrop.js`). */
const KEYED = Object.freeze({ ...MEDIA, greenScreen: true });

/** How many lines a rehearsal keeps, so a quote from its first minute can still be checked. */
const KEEP_LINES = 500;

/**
 * Build this start's session. It is not connected yet: the page attaches its
 * handlers first, then calls `connect()`.
 *
 * @param {object} options
 * @param {object} options.body what the mint is told: `{endUserId, scenario, level}`
 * @param {boolean} [options.greenScreen] ask for her over the key green
 * @param {object} [options.demo] a ready conversation for `?demo=1`, shaped like the SDK's
 * @param {Function} [options.createConversation] the SDK's factory (tests pass a double)
 * @param {typeof globalThis.fetch} [options.fetch]
 */
export async function createPersonaSession({ body, greenScreen = false, demo, createConversation, fetch }) {
  if (demo) return fromDemo(demo);
  const session = await createSession({ body, sdk: greenScreen ? KEYED : MEDIA, createConversation, fetch });
  return fromLive(session);
}

/** Her tracks, or null: the SDK's getter throws before the call is connected. */
function avatarOf(session) {
  try {
    return session.avatar ?? null;
  } catch {
    return null;
  }
}

/** Run `fn`, and never let a failure to hang up reach the page. */
const quietly = (fn) => Promise.resolve().then(fn).catch(() => {});

/** The demo: a scripted conversation's public events become `talk`. */
function fromDemo(session) {
  const talk = createTalk();
  const target = {
    onEvent(handler) {
      const stops = [session.onToolCall((call) => handler({ type: "tool-call", call }))];
      for (const type of PUBLIC_EVENTS) stops.push(session.on(type, (event) => handler({ ...event, type })));
      return () => stops.forEach((stop) => stop?.());
    },
    sendToolResult: (callId, output, how) => session.sendToolResult(callId, output, how),
  };
  return {
    backend: "demo",
    session,
    talk,
    connect: () => session.connect(),
    end: () => quietly(() => session.disconnect?.()),
    get id() {
      return session.id ?? null;
    },
    get avatar() {
      return avatarOf(session);
    },
    onToolCall: (fn) => session.onToolCall(fn),
    sendToolResult: (callId, output, how) => Promise.resolve(target.sendToolResult(callId, output, how)),
    onChange: (fn) => session.onChange(fn),
    onTalk(fn) {
      const stops = PUBLIC_EVENTS.map((type) =>
        session.on(type, (event) => {
          if (type === "user.transcript") talk.userLive(event.text);
          else if (type === "user.turn.ended") talk.userTurnEnded(event.text);
          else if (type === "agent.text") talk.agentText(event.turnId, event.text, event.atMs);
          else if (type === "agent.turn.ended") talk.agentTurnEnded(event.turnId, event.atMs);
          else return;
          fn({
            userTurn: type === "user.turn.ended" ? event.text : null,
            agentTurn: type === "agent.turn.ended" ? (event.spoken ?? "") : null,
          });
        }),
      );
      return () => stops.forEach((stop) => stop?.());
    },
    devPanelTarget: target,
  };
}

/**
 * One entry per turn: a speaker's consecutive lines joined. The transcript
 * starts a new line after a pause of 2.5 s, and the debrief checks a quote
 * within one turn, so without the join a person who paused mid-thought would
 * see their own words marked as a paraphrase. Joining can only accept words
 * the person said, in the order they said them; it never lets a quote they
 * did not say pass.
 */
export function turnsOf(transcriptLines) {
  const turns = [];
  for (const line of transcriptLines) {
    const who = line.role === "user" ? "you" : "them";
    const text = String(line.text ?? "").trim();
    if (text === "") continue;
    const last = turns.at(-1);
    if (last?.who === who) last.text = `${last.text} ${text}`;
    else turns.push({ who, text });
  }
  return turns;
}

/**
 * The words on Nuance Live. A spoken fragment carries no end-of-turn mark, so
 * the transcript groups fragments into lines by speaker and gap, and a turn is
 * finished when the other speaker starts. The person's turns include the one
 * still being said.
 */
function createLiveTalk() {
  const transcript = createTranscript({ keep: KEEP_LINES });
  let lastRole = null;
  const lines = () => turnsOf(transcript.lines());
  return {
    talk: {
      lines,
      turns: () => lines().filter((line) => line.who === "you").map((line) => line.text),
      lastFromThem: () => String(transcript.latestFrom("assistant")?.text ?? "").trim(),
      /** A typed turn: the runtime does not send it back, so the page writes it down as the person's. */
      typed(text) {
        if (transcript.ingest({ kind: "user.turn.ended", payload: { text } })) lastRole = "user";
      },
      clear() {
        transcript.clear();
        lastRole = null;
      },
    },
    /** One data event: null if it holds no words, else the turn it finished, if any. */
    take(event) {
      const taken = transcript.ingest(event);
      if (!taken) return null;
      const role = taken.line.role;
      const finished = taken.started && lastRole !== null && role !== lastRole ? turnsOf(transcript.lines().slice(0, -1)).at(-1) : null;
      lastRole = role;
      return { userTurn: finished?.who === "you" ? finished.text : null, agentTurn: finished?.who === "them" ? finished.text : null };
    },
  };
}

/** Nuance Live: the SDK's conversation, with its words as `talk` and its ends in this page's words. */
function fromLive(session) {
  const words = createLiveTalk();
  return {
    backend: BACKEND,
    session,
    talk: words.talk,
    connect: () => session.connect(),
    end: () => quietly(() => session.disconnect()),
    get id() {
      return session.id ?? null;
    },
    get avatar() {
      return avatarOf(session);
    },
    onToolCall: (fn) => session.onToolCall(fn),
    // The SDK's own result: a refused call is an error the persona reads, in the output itself,
    // and `reply: false` marks a result she reads without taking a turn.
    sendToolResult: (callId, output, how) =>
      session.sendToolResult(callId, how?.isError ? { error: { message: String(output) } } : output, how?.reply === false ? { reply: false } : undefined),
    onChange: (fn) => session.onChange((event) => fn(asPageChange(event))),
    onTalk: (fn) =>
      session.onDataEvent((event) => {
        const changed = words.take(event);
        if (changed) fn(changed);
      }),
    // The SDK's conversation has `onEvent` (from the seam) and `sendToolResult` itself.
    devPanelTarget: session,
  };
}
