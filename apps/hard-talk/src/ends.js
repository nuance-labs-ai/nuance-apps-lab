/**
 * How the page hears that a rehearsal ended, in its own words.
 *
 * The page reads the SDK's words (`reason`), which the pack's `endLine` turns
 * into a line, so each end code the wire can carry gets this page's words here.
 */

/**
 * Why a rehearsal ended, in the SDK's words. The SDK's own `reason` wins where
 * the pack knows it; otherwise the runtime's own word for the end
 * (`endReason`) decides: a safety stop still says it was what was said, a
 * time limit says time is up, an error says something went wrong, and an end
 * nobody here asked for says the rehearsal ended. A word outside these keeps
 * the session's own line.
 */
const SDK_REASONS = new Set(["time-limit", "policy-violation", "refused", "connection-lost", "ended"]);
const ENDS_AS = Object.freeze({
  expired: "time-limit",
  content: "policy-violation",
  connection_lost: "connection-lost",
  end_call: "ended",
  close_requested: "closed",
  error: "error",
});

/**
 * A Nuance Live change, in the words the page already reads (the SDK's).
 * `start-failed` becomes the page's "could not start" end.
 *
 * @param {object} event
 * @returns {object} the event for the page
 */
export function asPageChange(event) {
  if (event?.type === "start-failed") {
    return { type: "session-ended", reason: "refused", message: "Try again in a minute.", detail: event.reason ?? null };
  }
  if (event?.type !== "session-ended") return event;
  // A word outside these keeps the session's own line: the pack has no words for "unknown".
  const reason = SDK_REASONS.has(event.reason) ? event.reason : (ENDS_AS[event.endReason] ?? "unknown");
  return { ...event, reason, detail: event.reason ?? null };
}
