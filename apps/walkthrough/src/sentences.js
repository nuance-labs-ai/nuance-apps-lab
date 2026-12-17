/**
 * What the page says about a call when it has to work it out: each wait
 * while a call joins, why one could not start, why one ended, and why a
 * question did not go through; and what it says under the persona about the
 * board the two share: where her walkthrough is while it plays out of sight,
 * and what she has offered to walk through; and what is said of the board
 * shown on a phone or a tablet, on the screen that shows it and on the one
 * it is shown on. Every sentence is the page's own, says what happened and,
 * for a problem, ends with what to do. The sentences about a question are
 * written once, in `steps.js`, for the notebook and the rest of the page
 * alike.
 *
 * The words of the server and of the SDK are written for developers and can
 * change, so none of them is shown. The exceptions are the notices the
 * service writes for the person (a pause after policy violations,
 * maintenance, a guest's limit, and the reason a safety check ended a call)
 * and this server's sentences for a folder it will not open and for a board
 * it will not show, or a code it will not take, which it writes to be shown:
 * where the folder or the code was typed, in the sheet that asked for the
 * board to be shown, and on the board when the page's address named the
 * folder.
 */

import { about, fileName } from "./names.js";
import { failure } from "./steps.js";

/**
 * @typedef {object} Problem why a call could not start
 * @property {string} text the sentence to show
 * @property {number} retryAt when the person may try again, in milliseconds since the epoch: 0 for now,
 *   `Infinity` when trying again from this page cannot work
 */

/**
 * @typedef {object} Ending why a call ended
 * @property {string} text the sentence to show
 * @property {boolean} final whether no other call may be started from this page
 */

/** A wait, in words: "40 seconds", "a minute", "3 minutes". Nothing for a wait that is not known. */
function span(seconds) {
  if (typeof seconds !== "number" || !(seconds > 0)) return "";
  const rounded = Math.max(5, Math.round(seconds / 5) * 5);
  if (rounded < 60) return `${rounded} seconds`;
  const minutes = Math.round(rounded / 60);
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}

/**
 * The sentence for a wait while a call joins, from the SDK's own event.
 *
 * @param {{type: string, position?: number, estimatedWaitSeconds?: number|null, preparing?: boolean}} event
 *   `queue-changed`, `avatar-preparing` or `avatar-connected`
 * @param {string} name the persona being called
 * @returns {string|null} `null` for an event that is not a wait
 */
export function waiting(event, name) {
  const onTheWay = `${name} is on the way. This can take up to half a minute.`;
  if (event.type === "avatar-preparing") return onTheWay;
  if (event.type === "avatar-connected") return "Almost there…";
  if (event.type !== "queue-changed") return null;
  if (event.preparing || !(event.position > 0)) return onTheWay;
  const wait = span(event.estimatedWaitSeconds);
  return `${name} is busy. You're number ${event.position + 1} in the queue${wait ? `, about ${wait} away` : ""}.`;
}

/**
 * Why this server would not give the page a call.
 *
 * @param {number} status the HTTP status of its answer; 0 when it never answered. 404 is its answer for a
 *   project it no longer has
 * @returns {Problem}
 */
export function mintProblem(status) {
  const text =
    status === 429
      ? "Too many calls were started from here in the last minute. Wait a moment, then try again."
      : status === 503
        ? "Calls aren't set up on this page yet. Whoever runs it needs to check its Nuance key."
        : status === 403
          ? "Calls can't be started from this address."
          : status === 404
            ? "This project isn't on this computer any more. Reload the page."
            : "Couldn't start. Try again.";
  return { text, retryAt: 0 };
}

const MICROPHONE = {
  "permission-denied": (name) => `${name} needs your microphone to hear you. Allow it for this page, then try again.`,
  "device-not-found": () => "No microphone was found. Plug one in, then try again.",
  "device-in-use": () => "Another app is using your microphone. Close it, then try again.",
};

/** When an allowance renews, as a time of day where the person is; nothing for a time that cannot be read. */
function timeOfDay(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * Why a call that was asked for did not start.
 *
 * @param {object} failure
 * @param {unknown} [failure.error] what the SDK threw from `connect()`, or carried on the `session-ended` event
 *   of a start it refused
 * @param {boolean} [failure.refused] whether the service refused the call, as opposed to the call failing on
 *   its way
 * @param {string} name the persona being called
 * @param {number} [now] the time, in milliseconds since the epoch
 * @returns {Problem}
 */
export function connectProblem({ error, refused = false }, name, now = Date.now()) {
  const again = (text) => ({ text, retryAt: 0 });
  switch (error?.name) {
    case "MediaAccessError":
      return again((MICROPHONE[error.reason] ?? (() => "Your microphone didn't open. Check it, then try again."))(name));
    case "ActiveSessionError":
      return again("Another call is already running here, maybe in another tab. End it, then try again.");
    // These three carry a notice written for the person, shown as it was sent.
    case "PolicyCurfewError":
      return { text: error.message, retryAt: error.retryAfterSeconds > 0 ? now + error.retryAfterSeconds * 1000 : 0 };
    case "MaintenanceError":
      return again(error.message);
    case "GuestLimitError":
      return { text: error.message, retryAt: Infinity };
    case "ApiError": {
      const busy = error.code === "capacity_unavailable" || error.status === 429 || error.status === 503;
      if (!busy) break;
      if (error.status !== 429 || !error.renewsAt) return again(`${name} is busy right now. Try again in a moment.`);
      // Today's allowance of calls is spent: it comes back at a time the answer names.
      const back = timeOfDay(error.renewsAt);
      return again(back ? `Today's calls are used up. They're back at ${back}.` : "Today's calls are used up. Try again later.");
    }
    default:
      break;
  }
  const refusal = refused || ["ApiError", "LegalRequiredError"].includes(error?.name);
  return again(refusal ? "Calls can't be started from this page right now." : "Couldn't start. Try again.");
}

/**
 * Why a folder was not opened as a project, for the line under the field it was typed in. A folder the server
 * refuses comes with its own sentence, written to be shown as it is; what else can go wrong the page says.
 *
 * @param {{status: number, error: string}} refusal the status of the server's answer, 0 when it was not
 *   reached, and its sentence, empty when it gave none
 * @returns {string}
 */
export function openProblem({ status, error }) {
  if ((status === 400 || status === 403) && error) return error;
  if (status === 403) return "Projects can't be opened from this address.";
  if (status === 429) return "Too many folders were tried in the last minute. Wait a moment, then try again.";
  if (status === 0) return "The page couldn't reach its server. Check that it is running, then try again.";
  return "That folder couldn't be opened. Try again.";
}

/**
 * What the board says once when the page's address named a project the page does not show.
 *
 * @param {string} name the project the page shows in its place
 * @param {string} [why] the server's sentence for why, written to be shown as it is, when the folder is there
 *   and may not be opened or the page may open none; without one the project is gone
 * @returns {string}
 */
export function goneNotice(name, why = "") {
  return `${why || "That project is not on this computer any more."} This is ${name}.`;
}

/**
 * Why a call that was live is over.
 *
 * @param {{reason: string, endReason?: string, message?: string}} event the SDK's `session-ended` event, or
 *   `{reason: "hung-up"}` when the person ended the call themselves
 * @param {string} name the persona of the call
 * @returns {Ending}
 */
export function ending(event, name) {
  const over = (text) => ({ text, final: false });
  if (event.reason === "hung-up") return over("You ended the call.");
  // A safety check ended it: its reason is the service's to give, and the page offers no other call.
  if (event.reason === "policy-violation" || event.reason === "age-check") return { text: event.message || "This call was ended.", final: true };
  if (event.reason === "time-limit") return over("Time's up for this call.");
  if (event.reason === "connection-lost") return over("The connection dropped, so the call ended.");
  if (event.endReason === "end_call") return over(`${name} ended the call.`);
  if (event.endReason === "error") return over(`Something went wrong on ${name}'s side, so the call ended.`);
  return over("The call ended.");
}

/**
 * Why a question got no answer: the sentence the notebook writes under the question, for the rest of the page.
 *
 * @param {object} end how the question ended
 * @param {string|null} end.code the desk's code for it: `stopped`, `refused` (the server would not take it),
 *   `lost` (the answer broke off), or the code the server's stream gave
 * @param {number} [end.status] the HTTP status of the server's answer, for `refused`; 0 when it never answered
 * @param {string|null} [end.message] the server's own words, read only to tell its two limits apart
 * @param {number} [end.files] how many files went with the question
 * @param {string} by who was answering, as the page names it
 * @returns {string|null} `null` for a question that was stopped: nothing went wrong with it
 */
export function questionProblem({ code, status = 0, message = "", files = 0 }, by) {
  return code === "stopped" ? null : failure({ code, status, message, files }, by).line;
}

/**
 * What of the persona did not reach the page in a live call.
 *
 * @param {string[]} missing what the media helper says is missing, in its own nouns: her picture, her voice
 * @param {string} name the persona of the call
 */
export function mediaProblem(missing, name) {
  const picture = missing.some((one) => /picture/.test(one));
  const voice = missing.some((one) => /voice/.test(one));
  const what = picture === voice ? "picture and voice" : picture ? "picture" : "voice";
  return `${name}'s ${what} didn't come through. End the call and start again.`;
}

/**
 * Why the person's camera did not open.
 *
 * @param {unknown} error what `getUserMedia` rejected with
 */
export function cameraProblem(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Your camera is blocked for this page. Allow it, then try again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found.";
    case "NotReadableError":
    case "AbortError":
      return "Another app is using your camera. Close it, then try again.";
    default:
      return "Your camera didn't open. Check it, then try again.";
  }
}

/**
 * Where a walkthrough is while it plays out of the person's sight: behind another tab, or behind the notebook
 * where one pane shows at a time. The notice's button, Follow, shows it.
 *
 * @param {object} playing
 * @param {string} playing.name the persona who is explaining
 * @param {number} playing.stop the stop she is on, from 1
 * @param {number} playing.stops how many stops the walkthrough has
 * @param {string|{path?: string}|null} [playing.where] where that stop is: the path of its file, or the stop
 *   itself; a stop on a part of the map has no file
 * @returns {string} "Sam is on stop 5 of 6, in tools.js.", or "…, on the map."
 */
export function walkNotice({ name, stop, stops, where = null }) {
  const path = typeof where === "string" ? where : where?.path;
  return `${name} is on stop ${stop} of ${stops}, ${path ? `in ${fileName(path)}` : "on the map"}.`;
}

/**
 * What the persona has offered to walk through, for the notice that holds the button that takes her up on it.
 *
 * @param {object} offer
 * @param {string} offer.name the persona who offered
 * @param {import("./names.js").Named} offer.subject what she offered to walk through, as the page names it
 * @returns {string} "Sam can walk you through the desk." (… "this link", "stop 4", "desk.js")
 */
export function offerNotice({ name, subject }) {
  return `${name} can walk you through ${about(subject)}.`;
}

/**
 * The question that takes the persona up on an offer, as the person asks it by pressing the notice's button.
 *
 * @param {import("./names.js").Named} subject what she offered to walk through
 * @returns {string} "Walk me through the desk."
 */
export function offerQuestion(subject) {
  return `Walk me through ${about(subject)}.`;
}

// ───────────────────────────── the board on a phone: the screen that shows it ─────────────────────────────

/**
 * Why the board is not shown on a phone, for the line under the button that asked for it. What this server
 * refuses comes with its code for the refusal and its own sentence, written to be shown as it is; what else
 * can go wrong the page says.
 *
 * @param {{status: number, code: string, error: string}} refusal the status of the server's answer, 0 when it
 *   was not reached, with its code for the refusal and its sentence, each empty when it gave none
 * @returns {string}
 */
export function showProblem({ status, code, error }) {
  // The one refusal whose words were written for a developer: the server no longer has the page's project.
  if (code === "no_project") return "The project on this board is not open on this computer any more. Reload the page, then try again.";
  if (code && error) return error;
  if (status === 0) return "The page couldn't reach its server. Check that it is running, then try again.";
  return "The board couldn't be shown on a phone. Try again.";
}

/**
 * Why the board is shown on a phone no more, when nobody at this screen pressed for that.
 *
 * @param {import("./share/showing.js").Why} why
 * @returns {string} empty for an end that needs no word: the person stopped it, or the page went
 */
export function showingOver(why) {
  switch (why) {
    case "stopped":
    case "left":
      return "";
    case "taken":
      return "The board is now being shown from another tab of this computer, so it is no longer shown from this one.";
    case "moved":
      return "This computer left the network the board was shown on, so it is no longer shown.";
    case "idle":
      return "No phone had been in touch for half an hour, so the board is no longer shown.";
    case "guessed":
      return "Wrong codes were tried too many times, so the board is no longer shown.";
    default:
      return "The board is no longer being shown on a phone. Show it again for a new code.";
  }
}

/**
 * What the board's status line says once when a phone or a tablet has been let in.
 *
 * @param {"phone"|"tablet"|"screen"} kind what was let in
 * @returns {string} "The board is on your phone now."
 */
export function shownNotice(kind) {
  return `The board is on ${kind === "screen" ? "another screen" : `your ${kind}`} now.`;
}

// ───────────────────────────── the board on a phone: the screen it is shown on ─────────────────────────────

/**
 * @typedef {"idle"|"joining"|"live"|"ended"} CallState how the call stands on the screen that holds it
 */

/**
 * How the call on the other screen stands, for the line over the board alone.
 *
 * @param {CallState} call
 * @param {string} name the persona of that call
 * @returns {string}
 */
export function callNotice(call, name) {
  if (call === "joining") return `Calling ${name} on the other screen…`;
  if (call === "live") return `On a call with ${name}`;
  if (call === "ended") return "The call is over. What is on the board stays to read.";
  return "No call yet. Start one on the other screen.";
}

/**
 * The same in a few words, for a phone on its side, where the line has no row of its own.
 *
 * @param {CallState} call
 * @param {string} name
 * @returns {string}
 */
export function callChip(call, name) {
  if (call === "joining") return `Calling ${name}…`;
  if (call === "live") return name;
  return call === "ended" ? "Call over" : "No call yet";
}

/**
 * What stands in a file's place on a phone or a tablet, at a stop in a file the person attached to a question:
 * an attached file is shown on the screen it was attached on, and nowhere else.
 */
export const ATTACHED_THERE = "This stop is in a file that was attached on the other screen. Attached files are shown there only.";

/** How long the other screen may be out of reach before the line says so, and before it says what to check. */
const LOST_MS = 2_000;
const LOST_LONG_MS = 20_000;

/**
 * That the other screen is out of reach. A phone that slept comes back many times in a call, so a short loss
 * says nothing; a long one says what to check, with the way to try at once.
 *
 * @param {number} lostFor how long it has been out of reach, in milliseconds
 * @returns {{words: string, retry: boolean}|null} `null` while the loss is too short to say
 */
export function lostNotice(lostFor) {
  if (!(lostFor >= LOST_MS)) return null;
  if (lostFor < LOST_LONG_MS) return { words: "Lost the other screen. Trying again…", retry: false };
  // Either the network is between them, or the board is shown there no more and nobody could say so.
  return { words: "Can't reach the other screen. Check that both are on the same Wi-Fi, and that the board is still shown there.", retry: true };
}

/**
 * Why a code did not open the board, for the line under the field it was typed in. A code this listener
 * refuses comes with the server's own sentence, written to be shown as it is, and for a wrong one with how
 * many tries are left; what else can go wrong the page says.
 *
 * @param {{status: number, code: string, error: string, left?: number}} refusal how the code was answered
 *   (`share/device.js`): `unread` is what was typed and is no six digits
 * @param {{over?: boolean}} [page] `over` says the board was closed on this page before the code was given.
 *   A code that then reaches nothing was given to an address where no board is shown: the showing that was
 *   here is over, and the next one may listen at another address
 * @returns {string}
 */
export function codeProblem({ status, code, error, left }, { over = false } = {}) {
  if (code === "unread") return "The code is six digits. It is on the other screen.";
  if (code && error) return Number.isInteger(left) ? `${error} ${left} ${left === 1 ? "try" : "tries"} left.` : error;
  if (status === 0 && over) return "The board isn't shown at this address now. On the other screen, press “Show on your phone”, then scan the new code, or type the address and the code it shows.";
  if (status === 0) return "Couldn't reach the other screen. Check that both are on the same Wi-Fi, then try again.";
  return "That code didn't open the board. Try again.";
}

/**
 * What stands in the board's place once the board is shown here no more: what happened, and how to open it
 * again.
 *
 * @param {string} why the feed's word for its end (`share/follow.js`): `removed`, `another`, or any of the
 *   words for a showing that is over
 * @returns {{title: string, words: string}}
 */
export function closedNotice(why) {
  if (why === "another") return { title: "The board is open in another tab", words: "This tab stopped following it when the other one began." };
  // A screen that was removed is at the address of a showing that goes on: the new code is typed here.
  if (why === "removed") return { title: "The board is closed here", words: "This screen was removed on the other one. To open it again, press “Show on your phone” there, then scan or type the new code." };
  // A showing that is over listens nowhere, and the next one may listen at another address than this page's.
  return { title: "The board is closed here", words: "The other screen stopped showing its board on this one. To open it again, press “Show on your phone” there, then scan the new code, or type the address and the code it shows." };
}
