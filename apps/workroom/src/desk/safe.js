/**
 * The mask every answer and note passes through before it leaves the page.
 *
 * A phone number in a tool result can end the call, so anything that reads as
 * one is replaced and the text says how many were. Ordinary numbers are left
 * alone: amounts, years, dates, decimals, cell ranges and line numbers. Where
 * a word just before a number asks for a call or names a phone, the mask is
 * strict: whatever could be dialled is hidden, a range or an amount among it.
 * The text is then cut to the longest a result may be, with a last line that
 * says it was cut. Pure: no DOM, no network.
 */

/** The longest a tool result may be, in characters. */
export const LIMIT = 24000;

/** What stands where a number to call was. */
export const HIDDEN = "[number hidden]";

/** Dashes of every kind, the horizontal bar and the minus sign: each is read as the plain hyphen. */
const DASH = "\\u2010-\\u2015\\u2212";
const DASHES = new RegExp(`[${DASH}]`, "g");
/** What joins two groups of one number: one white-space character of any kind, a dot or a dash, a bracket, or both. */
const JOINT = `[\\s.\\-${DASH}]`;
const JOINED = `(?:\\)${JOINT}?\\(?|${JOINT}\\(?|\\()`;
/** Digit groups joined one at a time, with an optional plus in front. */
const RUN = new RegExp(`(?:\\+\\s?)?\\(?\\d+(?:${JOINED}\\d+)*`, "g");
/** White space that ends a line or a cell. A number is written whole on one side of it. */
const BREAK = /[\t\n\r\f\v\u2028\u2029]/;

const NAME = /[A-Za-z_]/;
const MONEY = /(?:[$€£¥₹]|\b(?:USD|EUR|GBP|JPY|INR|CAD|AUD))\s?$/;

/**
 * How words that ask for a call or name a phone begin. One of them, with at most `ENDING` letters more, among
 * the `NEAR` words before a number makes the mask strict about that number.
 */
const ASKS = ["call", "dial", "ring", "phone", "telephone", "tel", "mobile", "text", "sms", "fax", "reach", "contact", "line", "hotline", "helpline"];
const ENDING = 4;
const NEAR = 6;

/** The digits each word for a number stands for. `double` and `triple` say how often the next one counts. */
const SAID = new Map([["zero", 1], ["oh", 1], ["one", 1], ["two", 1], ["three", 1], ["four", 1], ["five", 1], ["six", 1], ["seven", 1], ["eight", 1], ["nine", 1], ["hundred", 2]]);
const TIMES = new Map([["double", 2], ["triple", 3]]);
/** A word for a number, or written digits that stand alone. */
const PIECE = new RegExp(`\\b(?:${[...SAID.keys(), ...TIMES.keys()].join("|")}|\\d+)\\b`, "gi");
/** What may stand between two said digits, and between a said digit and written ones. */
const PAUSE = new RegExp(`^[\\s,.\\-${DASH}]+$`);
const BESIDE = new RegExp(`^${JOINED}$`);

/** A year a table or a sentence might name. */
const year = (group) => group.length === 4 && group >= "1900" && group <= "2100";

/**
 * The words of a text that hold a letter, in order: where each begins, and whether it asks for a call. Words
 * that only say digits are left out: they are part of a number, not words about it.
 *
 * @param {string} source
 * @returns {{at: number, asks: boolean}[]}
 */
function wordsOf(source) {
  const found = [];
  const each = /\S+/g;
  for (let word = each.exec(source); word; word = each.exec(source)) {
    const parts = word[0].toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
    if (!parts.length || parts.every((part) => SAID.has(part) || TIMES.has(part) || part === "plus")) continue;
    found.push({ at: word.index, asks: parts.some((part) => ASKS.some((start) => part.startsWith(start) && part.length - start.length <= ENDING)) });
  }
  return found;
}

/**
 * Whether digit groups written on one line, with these joints, read as a phone number.
 *
 * @param {string[]} groups the runs of digits, in order
 * @param {string[]} joints what stands between them
 * @param {{plus: boolean, bracket: boolean, money: boolean}} how what stands before the first group; `money` is
 *   a sign of money with no word near that asks for a call
 */
function phone(groups, joints, how) {
  const digits = groups.reduce((sum, group) => sum + group.length, 0);
  if (how.plus) return digits >= 8;
  if (how.bracket) return digits >= 9;
  if (groups.length === 1) return digits >= 10 && !how.money;
  if (groups.length === 2) {
    // One dot between two groups is a decimal; a sign of money makes an amount.
    if (joints[0] === "." || how.money) return false;
    // 415555-0147: an area code run into the number. 07700 900123: ten digits or more, parted once by a space.
    return (groups[0].length === 6 && groups[1].length === 4) || (joints[0] === " " && digits >= 10);
  }
  // 1 555 0142, 1-555-0142: a local number with the country's one before it.
  if (groups.length === 3 && groups[0] === "1" && groups[1].length === 3 && groups[2].length === 4) return true;
  const spaced = joints.every((joint) => joint === " ");
  // 12 500 000: thousands parted by spaces.
  if (spaced && groups[0].length <= 3 && groups.slice(1).every((group) => group.length === 3)) return false;
  // 10000 6400 9300 8150: a row of amounts.
  if (spaced && groups.every((group) => group.length >= 4)) return false;
  // 192.168.100.200
  if (joints.every((joint) => joint === ".") && groups.every((group) => group.length <= 3)) return false;
  if (groups.every(year)) return false;
  // 2026-11-10 1430, 2026.11.10.1430: a date with a time after it.
  if (year(groups[0]) && groups[1].length <= 2 && groups[2].length <= 2 && joints[0] === joints[1] && (joints[0] === "-" || joints[0] === ".")) return false;
  // 0 0 1920 1080: a list of sizes. Only a number's first group is ever one digit.
  if (groups[0] === "0" || groups.slice(1).some((group) => group.length === 1)) return false;
  return digits >= 9 && groups[groups.length - 1].length >= 3;
}

/**
 * One run as it should be sent: whole, or with what reads as a number to call hidden.
 *
 * @param {string} run
 * @param {string} lead the text just before it
 * @param {string} tail the character just after it
 * @param {() => boolean} asks whether a word near before it asks for a call
 * @param {() => void} count called once for each number hidden
 */
function read(run, lead, tail, asks, count) {
  // Every kind of space and dash reads as the plain one. One character for one, so places in the two agree.
  const plain = run.replace(/\s/g, " ").replace(DASHES, "-");
  /** @type {{text: string, from: number, to: number}[]} */
  let groups = [];
  const each = /\d+/g;
  for (let group = each.exec(plain); group; group = each.exec(plain)) groups.push({ text: group[0], from: group.index, to: group.index + group[0].length });
  // A plus with eight digits or more after it, where a word asks for a call, is a number from abroad whatever
  // stands around it.
  if (plain[0] === "+" && groups.reduce((sum, group) => sum + group.text.length, 0) >= 8 && asks()) {
    count();
    return HIDDEN + run.slice(groups[groups.length - 1].to);
  }
  // A group that touches a letter belongs to a name, a cell address or a unit: A1048576, id_42, 1200px.
  const named = NAME.test(lead.slice(-1)) && groups[0].from === 0;
  groups = groups.slice(named ? 1 : 0, NAME.test(tail) ? -1 : groups.length);
  if (!groups.length) return run;
  const joint = (at) => plain.slice(groups[at].to, groups[at + 1].from);
  // A plus that adds is left where it is; a plus that begins the number goes with it.
  const plus = plain[0] === "+" && plain[1] !== " " && !/[A-Za-z0-9)\]]/.test(lead.slice(-1));

  /** What is hidden, as stretches of the run, in order. @type {{from: number, to: number}[]} */
  const hidden = [];
  /** @type {boolean[]} */
  const gone = groups.map(() => false);
  const hide = (first, last) => {
    let from = groups[first].from;
    let to = groups[last].to;
    if (plain[from - 1] === "(") from -= 1;
    if (first === 0 && plus) from = 0;
    // A bracket opened inside the stretch closes with it.
    if (plain[to] === ")" && plain.lastIndexOf("(", to) >= from && plain.lastIndexOf(")", to - 1) < plain.lastIndexOf("(", to)) to += 1;
    hidden.push({ from, to });
    for (let at = first; at <= last; at += 1) gone[at] = true;
  };

  // Each line's part of the run is one number, judged whole.
  for (let first = 0; first < groups.length; ) {
    let last = first;
    while (last + 1 < groups.length && !BREAK.test(run.slice(groups[last].to, groups[last + 1].from))) last += 1;
    const texts = groups.slice(first, last + 1).map((group) => group.text);
    const joints = texts.slice(1).map((_, at) => joint(first + at));
    const bracket = plain[groups[first].from - 1] === "(" && plain[groups[first].to] === ")" && texts[0].length >= 2 && texts[0].length <= 5;
    const money = MONEY.test(lead + run.slice(0, groups[first].from)) && !asks();
    const decimal = texts.length === 2 && joints[0] === ".";
    if (phone(texts, joints, { plus: plus && first === 0, bracket, money })) hide(first, last);
    // What is left may still hold one long bare run of digits.
    else if (texts.length > 1 && !decimal) {
      for (let at = first; at <= last; at += 1) {
        if (groups[at].text.length >= 10 && !(MONEY.test(lead + run.slice(0, groups[at].from)) && !asks())) hide(at, at);
      }
    }
    first = last + 1;
  }

  // Where a word asks for a call, any stretch that could be dialled is a number, on one line or across two:
  // ten digits or more in one piece, though a decimal point follows; three digits, three and four, or a one
  // in place of the first three; six and four; three and four.
  if (groups.length > 1 && asks()) {
    const size = (at) => (at < groups.length && !gone[at] ? groups[at].text.length : 0);
    for (let at = 0; at < groups.length; at += 1) if (size(at) >= 10) hide(at, at);
    for (let at = 0; at < groups.length - 1; at += 1) {
      const pair = joint(at) === " " || joint(at) === "-";
      if ((size(at) === 3 || (size(at) === 1 && groups[at].text === "1")) && size(at + 1) === 3 && size(at + 2) === 4) hide(at, at + 2);
      else if (size(at) === 6 && size(at + 1) === 4 && (pair || joint(at) === ".")) hide(at, at + 1);
      else if (size(at) === 3 && size(at + 1) === 4 && pair) hide(at, at + 1);
    }
  }

  if (!hidden.length) return run;
  hidden.sort((a, b) => a.from - b.from);
  let out = "";
  let done = 0;
  for (const stretch of hidden) {
    out += run.slice(done, stretch.from) + HIDDEN;
    done = stretch.to;
    count();
  }
  return out + run.slice(done);
}

/**
 * The text with numbers said in words hidden: words for digits in a row, written digits among them, that come
 * to seven digits or more, two of them or more said.
 *
 * @param {string} text
 * @param {() => void} count called once for each number hidden
 * @returns {string}
 */
function spoken(text, count) {
  let out = "";
  let done = 0;
  /** The stretch being read: where it began, where its last digit ended, and what it comes to. */
  let run = null;
  const close = () => {
    if (run && run.said >= 2 && run.digits >= 7) {
      out += text.slice(done, run.from) + HIDDEN;
      done = run.to;
      count();
    }
    run = null;
  };
  PIECE.lastIndex = 0;
  for (let piece = PIECE.exec(text); piece; piece = PIECE.exec(text)) {
    const word = piece[0].toLowerCase();
    const written = !SAID.has(word) && !TIMES.has(word);
    if (run && !(written || run.written ? BESIDE : PAUSE).test(text.slice(run.end, piece.index))) close();
    // A number does not begin with its hundred.
    if (!run && word === "hundred") continue;
    if (!run) run = { from: piece.index, to: 0, end: 0, digits: 0, said: 0, times: 1, written: false };
    run.end = piece.index + piece[0].length;
    run.written = written;
    if (TIMES.has(word)) {
      run.times = TIMES.get(word);
      continue;
    }
    const digits = written ? word.length : SAID.get(word) * run.times;
    run.digits += digits;
    if (!written) run.said += digits;
    run.times = 1;
    run.to = run.end;
  }
  close();
  return out + text.slice(done);
}

/**
 * The text with everything that reads as a phone number replaced.
 *
 * @param {unknown} value
 * @returns {{text: string, hidden: number}}
 */
export function mask(value) {
  const source = typeof value === "string" ? value : value == null ? "" : String(value);
  let hidden = 0;
  /** The source's words, read the first time a number needs them, and how many of them stand before the run in hand. */
  let words = null;
  let before = 0;
  const digits = source.replace(RUN, (run, index) => {
    const lead = source.slice(Math.max(0, index - 12), index);
    const tail = source.charAt(index + run.length);
    /** @type {boolean | null} */
    let asked = null;
    const asks = () => {
      if (asked !== null) return asked;
      if (!words) words = wordsOf(source);
      while (before < words.length && words[before].at < index) before += 1;
      asked = words.slice(Math.max(0, before - NEAR), before).some((word) => word.asks);
      return asked;
    };
    return read(run, lead, tail, asks, () => (hidden += 1));
  });
  const text = spoken(digits, () => (hidden += 1));
  return { text, hidden };
}

/**
 * The text as it may leave the page: phone numbers hidden and said to be,
 * and no longer than `max` characters, the last line saying so when it was cut.
 *
 * @param {unknown} value
 * @param {{max?: number}} [how]
 * @returns {string}
 */
export function safe(value, { max = LIMIT } = {}) {
  const { text, hidden } = mask(value);
  const said =
    hidden === 0 ? "" : hidden === 1 ? "\n[1 number hidden: it read as a phone number.]" : `\n[${hidden} numbers hidden: they read as phone numbers.]`;
  if (text.length + said.length <= max) return text + said;
  const cut = `\n[Cut: this was longer than ${max.toLocaleString("en-US")} characters. Read a smaller part for the rest.]`;
  const room = Math.max(0, max - cut.length - said.length);
  let body = text.slice(0, room);
  // End on a whole line when one ends nearby, and never on half of a character.
  const line = body.lastIndexOf("\n");
  if (line > room - 400 && line > 0) body = body.slice(0, line);
  const end = body.charCodeAt(body.length - 1);
  if (end >= 0xd800 && end <= 0xdbff) body = body.slice(0, -1);
  return (body + cut + said).slice(0, max);
}
