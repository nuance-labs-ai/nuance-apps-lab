/**
 * The board's commands as a person says them. The persona hands every
 * request to move the board to the page, and the page answers these few by
 * itself, as it answers "go on": a change of altitude ("show me the map",
 * "zoom out"), handing the board back ("you drive") and taking it ("I'll
 * drive"). Typed, the same words do the same. Each has the line the persona
 * is given to say once the page has done it. An altitude is the person's
 * lens: asking for one moves the pane and leaves the board with whoever has
 * it, so only the two driving phrases say whose the board is.
 *
 * A phrase is the whole of what was said, eight words at the most, once the
 * words around a request ("okay", "can you", "please") are set aside: "show
 * me the code that cancels" is a question, and the model's to answer.
 */
import { PERSONAS } from "./prompt.js";

/**
 * @typedef {"map"|"flow"|"code"} Altitude
 * @typedef {{do: "altitude", to: Altitude|"up"|"down"} | {do: "handBack"} | {do: "take"}} Phrase what the
 *   person asked of the board: an altitude, by name or one step up or down; that the board follow the
 *   walkthrough again; or that it be theirs
 */

/** The most words a phrase may be, once the words around it are set aside. */
const WORDS_MAX = 8;

const NAMES = Object.values(PERSONAS)
  .map((persona) => persona.name.toLowerCase())
  .join("|");
/** Words that lead into a request, or trail it, and carry none of it. */
const LEAD = `(?:ok|okay|so|now|and|then|well|alright|all right|right|um|uh|hey|yes|yeah|yep|sure|great|cool|thanks|thank you|please|actually|just|wait|hold on|hang on|can you|could you|would you|will you|can we|could we|shall we|let's|lets|let us|${NAMES})`;
const TAIL = `(?:please|now|then|again|instead|for me|for a second|for a moment|for a sec|quickly|real quick|thanks|thank you|${NAMES})`;

/** What was said as plain words: lower case, no punctuation, single spaces. */
const plain = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** What is left of what was said once the words around a request are set aside. */
const core = (text) => new RegExp(`^(?:${LEAD} )*(.*?)(?: ${TAIL})*$`).exec(plain(text))?.[1] ?? "";

const whole = (pattern) => new RegExp(`^(?:${pattern})$`);

/** The ways of asking to be shown something, before its name. */
const SEE =
  "(?:show me|show us|show|let me see|i want to see|i'd like to see|see|look at|go to|go back to|back to|take me to|take us to|switch to|jump to|open|bring up|pull up|to|up to|down to|on|in|into|go into|go up to|go down to|zoom out to|zoom in to|zoom into)";
const I_WILL = "i(?:'ll| will|ll)";
const TURN = "(?:it's |its |it is )?";

/** Each phrase the page answers, as a pattern for the whole of it, with what it asks. */
const PHRASES = [
  [`(?:${SEE} )?(?:(?:the )?(?:whole |project |project's )?map(?: view)?|(?:the )?big picture)`, { do: "altitude", to: "map" }],
  [`(?:${SEE} )?(?:the )?(?:flow|flow chart|flowchart|chart|steps|stops)(?: view)?`, { do: "altitude", to: "flow" }],
  [`(?:${SEE} )?(?:the )?(?:code|lines|source)(?: view)?`, { do: "altitude", to: "code" }],
  ["(?:go |move |go back |come )?up(?: (?:a|one) level)?|(?:one|a) level up|zoom out(?: a (?:bit|little|little bit))?|pull back|back up|back out|go higher|higher", { do: "altitude", to: "up" }],
  ["(?:go |move )?down(?: (?:a|one) level)?|(?:one|a) level down|zoom in(?: a (?:bit|little|little bit))?|(?:go )?deeper|go in|go further in|drill (?:in|down)|dive in", { do: "altitude", to: "down" }],
  [
    `${I_WILL} drive|i'm driving|let me drive|i want to drive|i'd like to drive|i drive|(?:can|may) i drive|${TURN}my turn|give me the (?:board|wheel)|hand me the board|` +
      `${I_WILL} take (?:it|over|the board)|let me take (?:it|over|the board)|(?:can|may) i take (?:it|over|the board)|let me look around|${I_WILL} look around`,
    { do: "take" },
  ],
  [
    `you drive(?: again)?|you can drive|drive|you take (?:it|over|the board)(?: back)?|you have the board|(?:back|over) to you|${TURN}your turn|take it back|` +
      "take the board(?: back)?|take over|show me where you are|where you are|where are you|where (?:were|are) we|take me back(?: to where (?:you are|we were))?|" +
      `take me to where you are|(?:go )?back to where (?:you|we) were|${I_WILL} follow(?: you| along)?|lead the way`,
    { do: "handBack" },
  ],
].map(([pattern, phrase]) => [whole(pattern), Object.freeze(phrase)]);

/**
 * What `text` asks of the board, when it is one of the phrases the page answers by itself.
 *
 * @param {string} text what the person said or typed, as it was heard
 * @returns {Phrase|null} `null` for anything else: a question, "go on", small talk
 */
export function phraseOf(text) {
  const said = core(text);
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  return PHRASES.find(([pattern]) => pattern.test(said))?.[1] ?? null;
}

/** Where the board is, as a line for the persona says it. */
const AT = Object.freeze({ map: "on the map", flow: "in the flow", code: "in the code" });

/**
 * The line the persona is given once the page has answered `phrase`: every hand-off gets one, since she waits
 * on each.
 *
 * @param {Phrase} phrase
 * @param {object} after how the board stands now that the page has acted
 * @param {Altitude} after.altitude the altitude it is at
 * @param {boolean} after.moved whether the phrase changed the altitude
 * @param {boolean} after.walking whether there is a walkthrough to drive
 * @param {number} after.stop the stop that walkthrough is at, from 1
 * @returns {string}
 */
export function lineFor(phrase, after) {
  if (phrase.do === "altitude") return after.moved ? `The board is ${AT[after.altitude]} now.` : `The board is already ${AT[after.altitude]}.`;
  if (!after.walking) return "Nothing is being walked through, so there is nothing to drive.";
  return phrase.do === "handBack" ? `You have the board again, at stop ${after.stop}.` : "The person has the board. Carry on; the page tells you where they go.";
}

const YES = "(?:yes|yeah|yep|yup|sure|ok|okay|please|alright|all right|absolutely|definitely|of course|why not)";
const DO_IT = "(?:go ahead|go for it|please do|do it|do that|let's do it|lets do it|let's do that|lets do that|sounds good|that would be great|i'd like that)";
const BARE_YES = whole(`(?:${YES}(?: ${YES})*(?: ${DO_IT})?|${DO_IT})(?: ${TAIL})*`);

/**
 * Whether `text` is a bare yes: assent and nothing else ("Yes.", "Sure", "Okay", "Yeah, go ahead"). Words that
 * ask for the walkthrough to carry on ("okay, go on", "next") are not: they say what they want.
 *
 * @param {string} text what the person said or typed
 * @returns {boolean}
 */
export function saysYes(text) {
  return BARE_YES.test(plain(text));
}
