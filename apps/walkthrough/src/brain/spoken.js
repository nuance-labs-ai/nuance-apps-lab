/**
 * What the model wrote for the persona to say (its final message, and each
 * stop of a walkthrough), made fit to be said aloud.
 *
 * The persona reads the line and says it in its own words. The voice
 * platform refuses a line that has the persona name the AI model or company
 * behind it, and can end a call over a phone number, so a sentence that does
 * either is left out here; the board is where such detail can go. So is a
 * sentence of code: a call or JSON is never handed over to be said.
 */

/** The longest line handed to the persona, in characters (the platform takes 2,000). */
export const SPOKEN_MAX = 700;

/** What the persona says when there is a result and no line left to say. */
export const ON_THE_BOARD = "It's on the board now. Have a look.";

/** The longest a lead-in of two sentences is, in characters: what the persona says in one go. */
export const LEAD_IN_MAX = 160;

const VENDOR =
  "(?:anthropic|claude|fable|mythos|opus|sonnet|haiku|open\\s?ai|chat\\s?gpt|gpt[- ]?\\d[\\w.]*|gemini|deepmind|llama|mistral|qwen|deep\\s?seek|grok|x\\.?ai)\\b";

const PAGE = "this (?:page|app|assistant|persona)";

/**
 * A sentence in which the speaker says which model or company it, or this
 * page, is or runs on. A model as a topic is not that, and neither is code
 * that uses one: "this file calls the Anthropic SDK" stays.
 */
const NAMES_ITSELF = [
  // I'm Claude; we're a GPT model; you're talking to Fable.
  `\\b(?:i am|i'm|i was|we are|we're|you're (?:talking|speaking) (?:to|with))\\b[^.!?]{0,40}\\b${VENDOR}`,
  // I run on Claude; this page is powered by Anthropic.
  `\\b(?:i|we|${PAGE})\\b[^.!?]{0,20}\\b(?:powered|built|made|trained|created|developed|run|runs|running|based)\\b[^.!?]{0,20}\\b(?:by|on|with)\\b[^.!?]{0,30}\\b${VENDOR}`,
  // Claude powers this page; Anthropic made me.
  `\\b${VENDOR}[^.!?]{0,30}\\b(?:powers?|runs?|is behind|made|built|trained|created) (?:me|us|${PAGE})\\b`,
  // My model is Claude; the model behind this page is Fable.
  `\\b(?:my|our) (?:model|brain|engine|backend|maker|creator)\\b[^.!?]{0,40}\\b${VENDOR}`,
  `\\b(?:model|brain|engine) (?:behind|powering|under) (?:me|us|${PAGE})\\b[^.!?]{0,40}\\b${VENDOR}`,
].map((pattern) => new RegExp(pattern, "i"));

/** A word that is a model's or its maker's, at the start of `word`: no person is named by one. */
export const VENDOR_WORD = new RegExp(`^${VENDOR}`, "i");

/** A model's or its maker's word anywhere in `text`. */
export const VENDOR_NAMED = new RegExp(`\\b${VENDOR}`, "i");

/**
 * On a pull request, what she may not say besides: a login or an address. Each is asked of one sentence. No rule
 * weighs whether a sentence claims that tests passed: the same words explain a test ("so the check passes") or are
 * someone's own claim told on, and a rule cannot tell which; her partner's instructions ask for a result only with
 * where it ran, and the server's own lines carry the place.
 */
const ON_A_PULL = [
  ["names a login", /(?:^|\s)@[A-Za-z0-9]/],
  ["names an email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
];

/**
 * @typedef {object} Theirs what of the open pull request is its author's text, for what she is given to be weighed
 *   against
 * @property {Set<string>} [names] the change's files, as `theirNames` gives them
 * @property {Set<string>} [words] every run of `RUN` words of the title and the description, as `theirWords` gives them
 */

/** How many words in a row of the author's are their words said again. */
const RUN = 10;

/** `text`'s words, lowercased, with no mark between them. */
const wordsOf = (text) => String(text).toLowerCase().match(/[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)*/gu) ?? [];

/** Each run of `RUN` words in a row of `words`, joined by a space. */
function runsOf(words) {
  const runs = [];
  for (let at = 0; at + RUN <= words.length; at += 1) runs.push(words.slice(at, at + RUN).join(" "));
  return runs;
}

/**
 * The author's words to weigh a sentence against: every run of ten words in a row of each text, whatever its case
 * and its marks. A run never spans two texts.
 *
 * @param {Iterable<string>} texts the title and the description, as the brief gives them
 * @returns {Set<string>}
 */
export function theirWords(texts) {
  const runs = new Set();
  for (const text of texts) for (const run of runsOf(wordsOf(text))) runs.add(run);
  return runs;
}

/** What `plain` leaves of a name, lowercased: names are weighed against what she would be given. */
const bareOf = (name) => name.replace(/[*_`~|]/g, "").toLowerCase();

/**
 * The names of a change's files to weigh a sentence against: each path as given, and the last part of each that has an
 * extension ("save.js"). A bare word with no extension ("server", "README") is too often a word of speech to be one.
 *
 * @param {Iterable<string>} paths every path of the change, in the project's form and the repository's
 * @returns {Set<string>}
 */
export function theirNames(paths) {
  const names = new Set();
  for (const path of paths) {
    const bare = bareOf(String(path));
    const last = bare.slice(bare.lastIndexOf("/") + 1);
    const extended = /.\.[^.]+$/.test(last);
    if (bare.includes("/") || extended) names.add(bare);
    if (extended) names.add(last);
  }
  return names;
}

/** A run of characters a path can be, in a sentence. */
const PATH_LIKE = /[^\s"'\u201c\u201d\u2018\u2019()<>,;!?]+/g;

/** Whether `sentence` names one of `names`, whole: "save.js", never "save.json". */
function namesOne(sentence, names) {
  for (const [token] of sentence.matchAll(PATH_LIKE)) {
    if (names.has(bareOf(token).replace(/[.:]+$/, ""))) return true;
  }
  for (const name of names) {
    if (/\s/.test(name) && sentence.toLowerCase().includes(name)) return true;
  }
  return false;
}

/** The reason a sentence of a pull-request thread may not be said, or `null`. */
function pullReason(sentence, theirs) {
  if (theirs?.names && namesOne(sentence, theirs.names)) return "names a file";
  if (theirs?.words && runsOf(wordsOf(sentence)).some((run) => theirs.words.has(run))) return "repeats their words";
  for (const [reason, patterns] of ON_A_PULL) {
    const hit = [patterns].flat().some((pattern) => pattern.test(sentence));
    if (hit) return reason;
  }
  return null;
}

/** Seven or more digits, as a phone number is written or read out. */
export const PHONE = /(?:\+?\d[\s().-]*){7,}/;

/**
 * A mark of code or of a call in a sentence: a brace, a square bracket, or a
 * quoted key with a colon and the start of a value (`"say": "…"`). A link's
 * brackets are gone by then (`plain`), and a quoted word before a colon in
 * speech is followed by words, not a value.
 */
const CODE = /[{}[\]]|"[\w$.-]{1,60}"\s*:\s*(?:["{[\d-]|true\b|false\b|null\b)/;

/** A brace that opens JSON, or a dict written out: one with a quoted key right inside. */
const OPENS = /\{\s*["']/;

/** How many more braces `sentence` opens than it closes. A bracket is left out: speech may leave one open. */
function depthOf(sentence) {
  let depth = 0;
  for (const mark of sentence) {
    if (mark === "{") depth += 1;
    else if (mark === "}") depth -= 1;
  }
  return depth;
}

/** Markdown and markup taken out, leaving words. */
function plain(text) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    // A tag opens on a letter, a slash or a bang: "fewer than" and "more than" in one sentence are not a tag.
    .replace(/<[a-zA-Z/!][^>]{0,200}>/g, " ")
    .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+[.)]|>)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** `text` in sentences, each with its closing punctuation. A point inside a number ends nothing. */
function sentences(text) {
  const out = [];
  const end = /[.!?]+["')\]]*(?:\s+|$)/g;
  let start = 0;
  for (let match = end.exec(text); match !== null && match[0] !== ""; match = end.exec(text)) {
    out.push(text.slice(start, end.lastIndex).trim());
    start = end.lastIndex;
  }
  out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

/**
 * The lead-in to a walkthrough, from the line made for the persona: its first sentence, and the second with
 * it when the two are short enough to be said in one go. The persona says a longer line in two replies, and
 * the second lands after the first stop's note has reached her, which leaves her explaining each stop one
 * behind the board.
 *
 * @param {string} line a line `spokenLine` made
 * @returns {{line: string, cut: boolean}} `cut` says whether anything after the lead-in was left off
 */
export function leadIn(line) {
  const all = sentences(line);
  const kept = all.length > 1 && all[0].length + 1 + all[1].length <= LEAD_IN_MAX ? all.slice(0, 2) : all.slice(0, 1);
  return { line: kept.join(" "), cut: kept.length < all.length };
}

/**
 * What the model is to do about words that left nothing to say, given what was left out of them.
 *
 * @param {string[]} dropped `spokenLine`'s `dropped`
 * @param {string} [otherwise] what to do when no reason was named
 * @returns {string}
 */
export function remedy(dropped, otherwise = "write plain words") {
  if (dropped.includes("names the model")) return "it says which AI model or company is behind this page, which may not be said; say what the code does instead";
  if (dropped.includes("has a phone number")) return "it has a phone number in it, which may not be said; leave the number out";
  if (dropped.includes("is not speech")) return "it holds code, braces or brackets, which cannot be said; write plain words";
  if (dropped.includes("names a file")) return "it names a file of the change, which is the author's text; say what the file is for";
  if (dropped.includes("repeats their words")) return "it repeats the author's words; say it in your own, and say whose it is";
  if (dropped.includes("names a login")) return "it names someone by a login, which may not be said; say their first name, or they";
  if (dropped.includes("names an email")) return "it holds an email address, which may not be said; say their first name, or they";
  return otherwise;
}

/**
 * The line to hand the persona, and what was left out of it.
 *
 * @param {string} text the model's final message
 * @param {{pulls?: boolean, theirs?: Theirs|null}} [on] `pulls`: the thread is one of pull requests, where she says
 *   other people's words in her own and a result only with where it ran or who says so; `theirs`: what of the open one
 *   is its author's text
 * @returns {{line: string, dropped: string[]}} `dropped` names each reason a sentence was left out
 */
export function spokenLine(text, { pulls = false, theirs = null } = {}) {
  const dropped = [];
  const kept = [];
  let length = 0;
  // A sentence that starts inside a brace another opened is code too: the text of a string in a JSON object.
  // Only a brace that opens JSON is carried on; one named in speech ("a block opens with {") ends with its sentence.
  let open = 0;
  for (const sentence of sentences(plain(String(text ?? "")))) {
    const inside = open > 0;
    open = inside || OPENS.test(sentence) ? Math.max(0, open + depthOf(sentence)) : 0;
    if (inside || CODE.test(sentence)) {
      dropped.push("is not speech");
      continue;
    }
    if (NAMES_ITSELF.some((pattern) => pattern.test(sentence))) {
      dropped.push("names the model");
      continue;
    }
    if (PHONE.test(sentence)) {
      dropped.push("has a phone number");
      continue;
    }
    const reason = pulls ? pullReason(sentence, theirs) : null;
    if (reason) {
      dropped.push(reason);
      continue;
    }
    if (length + sentence.length > SPOKEN_MAX) {
      dropped.push("too long");
      break;
    }
    kept.push(sentence);
    length += sentence.length + 1;
  }
  return { line: kept.join(" "), dropped: [...new Set(dropped)] };
}
