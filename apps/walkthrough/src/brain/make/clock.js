/**
 * The one setting of a call's length the server has, `CALL_SECONDS`: off
 * unless set, and able only to shorten a call. The page is told it with the
 * session, and ends the call itself at the smaller of it and the runtime's
 * own time, with the words the runtime's end has; nothing here keeps time.
 * It is for trying a call's end without a call of twenty minutes.
 */

/** The fewest and the most seconds the setting may name. */
export const CALL_MIN = 60;
export const CALL_MAX = 3_600;

/**
 * The seconds `CALL_SECONDS` names, or `null` when it is off: unset, empty, or anything but whole seconds from a
 * minute to an hour.
 *
 * @param {string|undefined} value
 * @returns {number|null}
 */
export function callSecondsFrom(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,5}$/.test(text)) return null;
  const seconds = Number(text);
  return seconds >= CALL_MIN && seconds <= CALL_MAX ? seconds : null;
}
