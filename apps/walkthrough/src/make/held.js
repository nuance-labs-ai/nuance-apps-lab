/**
 * A making call's run of covered hand-offs: the hand-offs she makes with no
 * new words from the person, each of which the page would answer with the
 * covered sentence. Every covered answer asks her for a reply, and in that
 * reply she may hand off again; so only the first of a run is answered, and
 * a later one is held unanswered until the next real line, which is told
 * under the newest hand-off and closes every held one: the persona waits on
 * each.
 *
 * A run ends with the person's new words (`heard`), with a real line told,
 * and with the call (one of these is made for each making call). The model's
 * own answers and the page's own lines are never held, nor a request's own
 * hand-offs closed with no line (`tell.closed`). A hand-off held when
 * the person's words settle may be hers for those words, handed off before
 * they came: the desk asks for words no later hand-off takes under the held
 * ones (`hear`).
 */
import { COVERED } from "./frame.js";

/**
 * @template {{result: (delegations: string[], line: string) => void}} T
 * @param {T} tell the call's own teller
 * @returns {{tell: T, handed: (delegation: string) => void, heard: () => void, readonly waiting: number,
 *   take: () => string[], hear: (event: object, desk: {owed: (held: object) => unknown}|null) => void}} `tell` in
 *   its place; `handed` as each hand-off arrives, for which is newest; `heard` when the person's words are settled or
 *   typed; `waiting`, how many are held, and `take`, which gives them over, newest first; `hear`, the session's events
 *   as the page hears them
 */
export function createHeld(tell) {
  /** Whether this run has had its covered answer. */
  let covered = false;
  /** Hand-offs held unanswered, oldest first. */
  let held = [];
  /** Each hand-off's place in the order they arrived. */
  const order = new Map();
  let count = 0;
  const age = (delegation) => order.get(delegation) ?? Infinity;

  const run = {
    tell: {
      ...tell,
      result(delegations, line) {
        // An empty line, or the covered sentence as news, is no line told: it neither counts nor ends a run.
        if (line === "" || (delegations.length === 0 && line === COVERED)) return tell.result(delegations, line);
        if (line === COVERED) {
          if (!covered) {
            covered = true;
            return tell.result(delegations, line);
          }
          held = [...held, ...delegations];
          return;
        }
        covered = false;
        if (held.length === 0) return tell.result(delegations, line);
        const open = [...new Set([...delegations, ...held])].sort((a, b) => age(a) - age(b));
        held = [];
        for (const delegation of open) order.delete(delegation);
        const newest = open.pop();
        tell.result([newest, ...open], line);
      },
      /** A request's own hand-offs and those adopted into it, closed with no line of its own: never the run's. */
      closed(delegations) {
        tell.result(delegations, COVERED);
      },
    },
    handed(delegation) {
      order.set(delegation, ++count);
    },
    heard() {
      covered = false;
    },
    get waiting() {
      return held.length;
    },
    take() {
      const taken = [...held].sort((a, b) => age(b) - age(a));
      held = [];
      for (const delegation of taken) order.delete(delegation);
      return taken;
    },
    hear(event, desk) {
      if (event.type === "session.delegation.created" && event.delegation?.target === "client") run.handed(event.delegation.id);
      if (event.type !== "session.input_transcript.done" || String(event.transcript ?? "").trim() === "") return;
      run.heard();
      if (held.length > 0) void desk?.owed(run);
    },
  };
  return run;
}
