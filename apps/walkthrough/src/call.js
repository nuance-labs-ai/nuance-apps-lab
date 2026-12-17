/**
 * The call: one Nuance Live conversation with the persona, and what this
 * page tells the persona during it.
 *
 * The persona hands requests to the page (`session.delegation.created`), and
 * the page answers each with appends that name it: progress as
 * `session.thinking.append`, the result as `session.commentary.append`, which
 * the persona then says in its own words. News with no hand-off to name (a
 * typed request, a dropped file, where the person went on the board) goes in
 * as plain appends. Each stop of a walkthrough is a `response.create` whose
 * note the persona explains, and so is an offer she is asked to make.
 */
import { createNuanceConversation } from "@nuancelabs/js-sdk";

import { ON_THE_BOARD } from "./brain/spoken.js";
import { TOLD } from "./desk.js";

/** The most characters an append may carry. */
const APPEND_MAX = 2_000;

/**
 * What this page can show, said as it asks for a session: the project's map above the code. The thread's
 * model is then given the map, stops on its parts and a walkthrough's branches.
 */
export const SHOWS = Object.freeze({ map: true });

/** The person's own words or a file's name, quoted inside a note to the persona. */
const quoted = (text, max = 400) => `"${String(text).replace(/["\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max)}"`;

/**
 * Ask this server for a session.
 *
 * @param {{endUserId: string, persona: string, thread: string|null, shows?: {map: boolean}, project?: string}} body
 *   `shows` is what the page can show (`SHOWS`); without it the thread is one of a page that shows the code
 *   alone. `project` is the project the session is about; without it, the server's own
 * @returns {Promise<{token: string, host: string, persona: {id: string, name: string}, opening: string,
 *   brain: {thread: string, model: string, label: string, live: boolean}}>}
 */
export async function mint(body, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl("/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const minted = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(minted.error ?? "The server could not start a call.");
  return minted;
}

/**
 * @param {object} options
 * @param {Awaited<ReturnType<typeof mint>>} options.minted
 * @param {typeof createNuanceConversation} [options.createConversation] the SDK's factory (tests pass a double)
 */
export function createCall({ minted, createConversation = createNuanceConversation }) {
  const conversation = createConversation({
    // One token, spent once: the SDK asks for it as the conversation starts.
    token: async () => minted.token,
    // The SDK defaults to production, and a token is only good where it was minted.
    host: minted.host,
    // The camera is never published: when the person turns it on, it is the model's to look through.
    mediaDevices: { cameraEnabled: false },
  });

  let sent = 0;
  /** What to do when the session refuses an append, by the append's event id. */
  const refused = new Map();
  conversation.onInterfaceEvent((event) => {
    const id = event?.type === "error" ? event.error?.client_event_id : event?.client_event_id;
    if (typeof id !== "string" || !refused.has(id)) return;
    const retry = refused.get(id);
    refused.delete(id);
    if (event.type === "error") retry(event.error?.code);
    // Nothing answers a note the session took, so the map is kept short by hand.
    if (refused.size > 40) refused.delete(refused.keys().next().value);
  });

  /** Send one event; one sent after the call has ended is dropped. */
  const send = async (event) => {
    try {
      await conversation.sendInterfaceEvent(event);
    } catch {
      // Not connected: there is nobody to tell.
    }
  };

  function append(kind, delegation, content, onRefused) {
    const id = `sb_${++sent}`;
    if (onRefused) refused.set(id, onRefused);
    return send({ type: `session.${kind}.append`, event_id: id, delegation_id: delegation, content: content.slice(0, APPEND_MAX) });
  }

  /**
   * The line for the persona to say. A hand-off the session no longer has
   * gets its line as plain news; a line the session will not take is
   * replaced by one that points at the board, so the hand-off still closes,
   * and `onRefused` is told.
   */
  function say(delegation, line, onRefused) {
    append("commentary", delegation, line, (code) => {
      if (code === "invalid_delegation_id" && delegation !== null) say(null, line, onRefused);
      else if (code === "instructions_refused" && line !== ON_THE_BOARD) {
        say(delegation, ON_THE_BOARD);
        onRefused?.();
      }
    });
  }

  return {
    conversation,
    /** Have the persona open the conversation; `pieces` are titles already on the board from an earlier call. */
    open(pieces = []) {
      if (pieces.length === 0) return send({ type: "response.create", response: { instructions: minted.opening } });
      append("thinking", null, `This call continues an earlier one with the same person. The board already shows: ${pieces.map((title) => quoted(title, 80)).join(", ")}.`);
      return send({
        type: "response.create",
        response: { instructions: `Welcome the person back in one short sentence as ${minted.persona.name}, and ask what is next.` },
      });
    },
    tell: {
      progress: (delegation, text) => append("thinking", delegation, text),
      /** The line under the first hand-off it answers; `onRefused` when the session will not take it. */
      result(delegations, line, onRefused) {
        const [first = null, ...rest] = delegations;
        say(first, line, onRefused);
        for (const other of rest) append("commentary", other, TOLD.covered);
      },
      typed(text) {
        append(
          "thinking",
          null,
          `The person typed this on the page: ${quoted(text)}. Your partner has it already, so do not hand it off. Tell the person in a few words that you are on it.`,
        );
        send({ type: "response.create" });
      },
      /** Ask the persona to explain a stop of a walkthrough; `onRefused` when the session will not take the note. */
      stop(note, onRefused) {
        const id = `sb_${++sent}`;
        refused.set(id, onRefused);
        send({ type: "response.create", event_id: id, response: { instructions: note.slice(0, APPEND_MAX) } });
      },
      /** Ask the persona for a reply, bare: it answers what was appended before it, once she is done speaking. */
      reply: () => send({ type: "response.create" }),
      /** Stop the persona's reply where it stands. */
      hush: () => send({ type: "session.output_audio.interrupt" }),
      /** Quiet news for the persona: nothing it has to say. */
      context: (text) => append("thinking", null, text),
      /**
       * Ask the persona for one reply of its own, from `text`: an offer to walk the person through what they
       * are looking at. `onRefused`, if given, is called when the session will not take the note.
       */
      offer(text, onRefused) {
        const id = `sb_${++sent}`;
        if (onRefused) refused.set(id, onRefused);
        send({ type: "response.create", event_id: id, response: { instructions: text.slice(0, APPEND_MAX) } });
      },
      dropped(names) {
        append(
          "thinking",
          null,
          `The person put ${names.length === 1 ? "a file" : "files"} on the page: ${names.map((name) => quoted(name, 80)).join(", ")}. Your partner reads ${names.length === 1 ? "it" : "them"} with the person's next request, so hand that request off.`,
        );
      },
    },
  };
}
