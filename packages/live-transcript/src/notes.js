/**
 * The runtime's notes to the agent, which are not anybody speaking.
 *
 * The runtime narrates a session on the **user's own transcript channel**. A
 * page that shows those fragments tells a participant they said things they
 * never said, and — worse — any guard that checks an answer against "what they
 * said" is checking it against the runtime's words.
 *
 * The notes, verbatim:
 *
 *     (User Connected)
 *     (The user's camera is off, so you cannot see them. Do not describe or
 *      react to how they look or what is around them)
 *     (camera, 00:29)
 *     (User quiet for 0.7 seconds)
 *     (The user cut you off, so your last message was not heard in full)
 *
 * **And they can be a prefix.** With voice only, that long camera note arrives
 * glued to the front of a real line: the note, then the words the person
 * actually said, in one fragment. Dropping the whole fragment would throw away
 * their answer; keeping it whole would put the runtime's words in their mouth.
 * So the note comes off the front and what remains is theirs.
 *
 * ## Narrow on purpose
 *
 * Two tests have to agree before anything is removed: **where** it is — at the
 * very start, fully closed, bounded in length — and **what it says**, which has
 * to read like a note about the user, their camera or the agent's instructions.
 * Both together, because either alone is wrong: position alone eats a person
 * beginning a sentence with "(laughs)", and wording alone eats somebody talking
 * about their camera mid-sentence.
 */

/**
 * A leading parenthesised aside: at the very start, closed, length-bounded.
 *
 * The lower bound keeps "(a)" and "(um)" out of it; the upper bound stops a
 * runaway match swallowing a paragraph that merely contains brackets.
 */
const LEADING_NOTE = /^\s*\(([^)]{8,400})\)\s*/;

/** What makes a bracketed opening the runtime talking, rather than a person. */
const NOTE_WORDS =
  /\b(the user|user'?s?|camera|do not describe|you cannot see|cut you off|not heard in full)\b/i;

/** The most notes that can be stacked on one fragment before we stop looking. */
const MOST_STACKED = 4;

/**
 * The notes the runtime is known to send.
 *
 * The pattern above already covers every one of them; this list pins each
 * known note by name, so that one cannot quietly stop being recognised if
 * the pattern is ever tightened.
 */
export const KNOWN_NOTES = [
  "(User Connected)",
  "(User Disconnected)",
  "(The user's camera is off, so you cannot see them. Do not describe or react to how they look or what is around them)",
  "(The user cut you off, so your last message was not heard in full)",
];

/**
 * Take any runtime notes off the front of a line.
 *
 * @param {string} text one transcript fragment's text
 * @returns {string} what the person actually said — "" if the line was only notes
 */
export function withoutNotes(text) {
  let said = String(text ?? "");

  for (let round = 0; round < MOST_STACKED; round += 1) {
    const found = LEADING_NOTE.exec(said);
    if (!found || !NOTE_WORDS.test(found[1])) break;
    said = said.slice(found[0].length);
  }

  return said;
}

/**
 * Was this fragment nothing but the runtime talking?
 *
 * @param {string} text the original fragment text
 */
export function isOnlyNote(text) {
  const said = String(text ?? "");
  if (said.trim() === "") return false;
  return withoutNotes(said).trim() === "";
}
