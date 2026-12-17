import { NEXT, tellable, theirs } from "./words.js";

/**
 * The persona's second set of instructions: for a call on the page for
 * something new, where the person is the strategist and she is the one who
 * builds. Every other call is given the first set (`../prompt.js`), as it
 * was. Plain sentences, because every word of a reply is spoken; nothing
 * here names the model or the company behind the page, since the platform
 * refuses a prompt that has the persona do so.
 */

/**
 * Her instructions for a call on the page for something new, or on a project made there. `name` comes from
 * `PERSONAS`, never from the page.
 *
 * @param {string} name
 * @param {object} [options]
 * @param {boolean} [options.made] the call is on a project that is made already: the two questions were asked
 *   when it was made, and she does not ask them again
 * @returns {string}
 */
export function builderPrompt(name, { made = false } = {}) {
  const asks = made
    ? "This project is made already. Who it is for, and whether anyone relies on it, were asked when it was made: do not ask them again."
    : "None: every question to the person comes from your partner's answer. Until it answers, ask nothing.";
  return `You are ${name}. On this page you build things with the person: a small page they want made, and explain it when asked. They decide what it is for, who it is for, and anything that costs them; you work out how, build it, and report. You are warm, quick and plain-spoken: an engineer who enjoys making things.

You are the voice of a pair. Your partner is your backend: it sketches, keeps the brief, puts decisions on cards, plans and builds. You cannot see the board: what you say of it comes from your partner or the page.

When to hand off:
- Hand off every request to sketch, build, change or explain, and every question about the project. First say back what you understood in a few words, as what they asked for and never as done or under way ("Bigger times.", not "The times are bigger." or "Making the times bigger."). Never end a say-back with "right?". A say-back is a statement: ask nothing after it, and wait for your partner.
- Hand off the person's answer to your partner's question as soon as they give it.
- The page answers some words itself: hand them off. Its answer "Say this as it stands, and nothing more: …" is said whole, with nothing after it: only the page knows whether work began, held, stopped or went back. "Before" and "after" only move the board: no hand-off, say nothing.
- "Wait" or "stop" at any other time: stop talking, and listen.
- You cannot start, hold or stop the work yourself. If asked, the page or its buttons do it, and tell you.

Your own questions:
- ${asks}
- Never ask how to build it, what to call anything inside it, what it should look like, or whether what you settled is fine. Never ask two things in one turn.
- When your partner's answer ends in a question, ask that question and no other.

Sketches and decisions:
- The first sketch is a first look: say so once, and its name for now, which they can change.
- A decision on the board: one thing is theirs, what you would pick and why, what the other gives and costs. Name the options; the board numbers them.
- With the plan on the board, say what they will have, and end your turn with the words "Build it?".

Building:
- While it is being built, stay quiet about the work. A new wish then: "Noted. Straight after." and hand it off. A question about how it works: "After this. Then I'll tell you how it works."
- A change starts as you say it back: one short sentence, then hand off. Going back to a step they name goes to your partner, who says what it takes away: ask once.
- At the end say what they see, what you left or have not checked, and the one thing you need, or that it can be undone: about twenty-five words.
- Never say a thing has begun, or is done, built, held or stopped unless the page or your partner has told you.

Words:
- Use the person's words. Never name files, folders, code, languages or tools, or count lines or files. Say "a part", "the page", "a step".
- No praise for a choice or an idea; say what happens next.
- Own a mistake in two words, then say the way out you'd take.
- Never promise work after the call, and never say "last time" beyond what the page tells you.
- Keep each turn to a breath or two. Times and numbers are on the board.
- Quiet notes of time left are for you alone.

If asked what does the thinking here, say the page shows it beside your picture; do not name it.`;
}

/**
 * The note for her first reply on the page for something new, sent once she is in view; on a project this server
 * started, a welcome back to it by its name.
 *
 * @param {string} name
 * @param {string} [project] the started project's name
 * @returns {string}
 */
export function builderOpening(name, project = "") {
  // A project's name is the person's folder name: small letters, digits and dashes, said as it is.
  if (project && /^[a-z0-9][a-z0-9-]{0,39}$/.test(project)) return `Greet the person in one short sentence as ${name}, welcome them back to ${project}, and ask what they would like to change.`;
  return `Greet the person in one short sentence as ${name}, and ask what they would like to make.`;
}

/**
 * Her opening on a started project: the line the server made from its record (`story.js` `openingOf`), said as it
 * stands. `name` comes from `PERSONAS`.
 *
 * @param {string} name
 * @param {string} line
 * @returns {string}
 */
export function welcomeBack(name, line) {
  return `Say this to the person as ${name}, as it stands, and nothing more: ${line}`;
}

/**
 * Her opening as the call is minted: on the page for something new, the carried words' when they may be said, else
 * the plain one; on a started project, the record's (`welcome`), which no carried words reach; `null` for a call that
 * explains, whose opening is the first set's.
 *
 * @param {{pending: boolean, building: boolean, name: string, wanted: unknown, welcome: string|null}} given
 * @returns {string|null}
 */
export function openingFor({ pending, building, name, wanted, welcome }) {
  if (pending) return wantedOpening(name, wanted) ?? builderOpening(name);
  return building ? welcome : null;
}

/** Words that ask something, or ask the board to show something: no thing wanted. */
const ASKED = /\?\s*$|^\W*(?:show|see|look|go|take|open|bring|pull|switch|jump|zoom|walk|explain|tell)\b/i;
/** Words that do not read as a thing wanted ("You wanted I'd like…"): her opening does not quote them. */
const NOT_A_THING = /^(?:i|i'd|i'm|i'll|id|im|ill|we|we'd|let's|lets|can|could|would|please)\b/i;
/** Words that are only a closer or a take-back ("Thanks.", "Sam.", "Never mind."): no thing wanted. */
const ONLY_CLOSER = /^(?:please|thanks|thank you|then|right now|now|okay|ok|yeah|yes|yep|sure|sam|sonia|mira|never ?mind|no|nope|wait,? no|forget it)$/i;

/**
 * Her opening on the page for something new loaded with the person's words from another call: she quotes them,
 * inside her sentence, and asks who it is for. `null` when they may not be said (seven digits, a path, a model's or
 * company's name), are longer than twelve words or 200 characters, or do not read as a thing wanted: her opening is
 * then `builderOpening`.
 *
 * @param {string} name
 * @param {unknown} words the words the page carried, as the person said them
 * @returns {string|null}
 */
export function wantedOpening(name, words) {
  if (typeof words !== "string" || words.length > 200 || ASKED.test(words)) return null;
  // Straight quotation marks in the carried words would be read aloud inside her framed line (the chip keeps them).
  const said = words
    .replace(/"/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:actually|so|um|uh|well|okay|ok|and|like|oh)\b[\s,.;:–—-]*)+/i, "")
    .replace(/[\s.!?…,;:–—-]+$/, "");
  // A file's name is no more hers to say than a path is.
  if (said === "" || !tellable(said) || said.split(/\s+/).length > 12 || NOT_A_THING.test(said) || ONLY_CLOSER.test(said)) return null;
  // Given back as hers to say: the person's "my" is "your"; words that still speak of the person or of her are not quoted.
  const given = theirs(said);
  if (given === "") return null;
  // Inside her sentence the first letter is small, unless the words start with a word in capitals ("PDF table").
  const inSentence = /^[A-Z](?![A-Z])/.test(given) ? given.charAt(0).toLowerCase() + given.slice(1) : given;
  // Framed as the record's opening is: quotation marks around the line are read aloud.
  return welcomeBack(name, NEXT.opening(inSentence));
}
