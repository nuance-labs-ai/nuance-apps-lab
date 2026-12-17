/**
 * What the status line says while a rehearsal waits for a seat, and when the
 * server ends one. Pure: the page passes the SDK's events and shows the text.
 */

import { greenScreenRefused } from "@nuance-app-library/green-screen/views";
import { PERSONA } from "./persona.js";

const NAME = PERSONA.name;

/**
 * The SDK's `queue-changed` event as a status line: always a place in line,
 * never a bare "connecting".
 *
 * @param {{position?: number, estimatedWaitSeconds?: number|null, preparing?: boolean}} event
 */
export function queueLine(event) {
  if (event?.preparing === true) return `You are next. ${NAME} is getting ready…`;
  const position = Number(event?.position);
  const where = Number.isInteger(position) && position > 0 ? `You are number ${position} in line` : "You are in line";
  const wait = Number(event?.estimatedWaitSeconds);
  if (!Number.isFinite(wait) || wait <= 0) return `${where} for the rehearsal room.`;
  const about = wait < 60 ? `${Math.ceil(wait / 5) * 5} seconds` : `${Math.round(wait / 60)} min`;
  return `${where} for the rehearsal room, about ${about}.`;
}

const ENDED = Object.freeze({
  "time-limit": "Time is up for this rehearsal.",
  "policy-violation": "This rehearsal was ended because of what was said.",
  refused: `${NAME} could not start this rehearsal.`,
  "connection-lost": "The connection dropped, so the rehearsal ended.",
  closed: "The rehearsal ended.",
  error: "Something went wrong on our side, so the rehearsal ended. Try again in a minute.",
  ended: `${NAME} ended the rehearsal.`,
});

/** A line the library wrote ("the session was ended"), as a sentence. */
const asSentence = (text) => `${text[0].toUpperCase()}${text.slice(1).replace(/[.!]?$/, ".")}`;

/**
 * The SDK's `session-ended` event as a status line. A reason this pack has no
 * words for keeps the library's own line (`said`) when it gave one, and
 * otherwise reads as a plain end, not an error.
 *
 * @param {{reason?: string, message?: string, said?: string}} event
 */
export function endLine(event) {
  const said = typeof event?.said === "string" ? event.said.trim() : "";
  if (!Object.hasOwn(ENDED, event?.reason ?? "") && said !== "") return asSentence(said);
  const line = Object.hasOwn(ENDED, event?.reason ?? "") ? ENDED[event.reason] : ENDED.ended;
  return event?.reason === "refused" && typeof event.message === "string" && event.message.trim() !== ""
    ? `${line} ${event.message.trim().slice(0, 160)}`
    : line;
}

/**
 * Whether an end is this deployment refusing the green screen on a start that
 * asked for it. The SDK says that refusal as a `session-ended` to the page's
 * handlers before `connect()` throws it, and the page's start then begins
 * again with her on her own backdrop: so this end is not the rehearsal's, and
 * stopping on it would cancel that second start.
 *
 * @param {object} event the SDK's `session-ended`, with the error it carries
 * @param {boolean} keyed whether the start asked for her over the key green
 */
export function refusedKeyedStart(event, keyed) {
  return keyed === true && event?.reason === "refused" && greenScreenRefused(event.error);
}
