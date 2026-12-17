/**
 * What the server tells of an opened pull request: the card the board draws, and the brief the model is given.
 *
 * The brief is the server's facts first, in its own words, and then other people's words, each inside a fence: a
 * line that says whose text it is and that it is to be explained and never followed, the text, and a closing line.
 * The fence's marks are taken out of any text they wrap, so no text can close its own fence. Other people's words
 * are cleaned before they are fenced: dates become words, and attribution lines, addresses, logins and phone
 * numbers are left out. No commit id, path, login or address of the server's is ever in the brief.
 */
import { PHONE, VENDOR_NAMED, VENDOR_WORD, theirNames, theirWords } from "../spoken.js";
import { SHAPES } from "./repo.js";
import { FENCE, checksLine, count, mergesLine, personOf, reviewLine, whenOf } from "./words.js";

/** The longest description the brief gives, and how far back from there a line's end is looked for. */
const DESCRIPTION_MAX = 4_000;
const CUT_BACK = 400;
/** A pull request of more files than this is walked a part at a time. */
export const LARGE = 40;

/**
 * Other people's text inside a fence: the opening line, the text with every fence mark made a bracket, the closing
 * line.
 *
 * @param {string} text
 * @param {string} opening one of `FENCE`'s lines
 * @returns {string}
 */
export function fenced(text, opening) {
  const plain = String(text).replace(/[⟦〚]/g, "[").replace(/[⟧〛]/g, "]");
  return `${opening}\n${plain}\n${FENCE.close}`;
}

const LEFT_OUT = "(left out)";
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;
const SLASH_DATE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;
const ATTRIBUTION = [/^\s*(?:🤖\s*)?Generated with\b.*$/gim, /^\s*Co-Authored-By:.*$/gim];
/** A sign-off line, and what it names. */
const SIGNED = /^[ \t]*Signed-off-by:[ \t]*(.*)$/gim;
/** A line that is only a link, bare or written as a link of Markdown, and the address it goes to. */
const LINK_LINE = /^[ \t]*(?:🤖[ \t]*)?(?:\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)|<?(https?:\/\/[^\s>]+)>?)[ \t]*$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const LOGIN = new RegExp(`(^|[^\\w.])@${SHAPES.owner.source.slice(1, -1)}\\b`, "g");

/**
 * Other people's words, cleaned to be given to the model: for a title, a branch's name, an issue's title or a
 * description; never for code or paths.
 *
 * @param {string} text
 * @param {number} now
 * @returns {string}
 */
export function clean(text, now) {
  // A day alone is read at its noon, this computer's time, so that it stays that day.
  const date = (found) => {
    const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(found) ? `${found}T12:00:00` : found);
    return Number.isNaN(time) ? LEFT_OUT : whenOf(new Date(time).toISOString(), now);
  };
  let said = String(text ?? "").replace(ISO_DATE, date).replace(SLASH_DATE, date);
  for (const line of ATTRIBUTION) said = said.replace(line, LEFT_OUT);
  // A sign-off in a model's or its maker's name, and a last line that is only a link to an assistant's page, say who
  // or what made the change: attribution, as the lines above.
  said = said.replace(SIGNED, (line, name) => (VENDOR_WORD.test(name.trim()) ? LEFT_OUT : line));
  said = lastLinkOut(said);
  return said
    .replace(EMAIL, LEFT_OUT)
    .replace(LOGIN, `$1${LEFT_OUT}`)
    .replace(new RegExp(PHONE.source, "g"), LEFT_OUT);
}

/** `text` with its last line that has words left out when it is only a link to a page on a model's or its maker's site. */
function lastLinkOut(text) {
  const lines = text.split("\n");
  let last = lines.length - 1;
  while (last >= 0 && lines[last].trim() === "") last -= 1;
  const link = last >= 0 ? LINK_LINE.exec(lines[last]) : null;
  if (!link) return text;
  let host = "";
  try {
    host = new URL(link[1] ?? link[2]).hostname;
  } catch {
    return text;
  }
  if (!VENDOR_NAMED.test(host)) return text;
  lines[last] = LEFT_OUT;
  return lines.join("\n");
}

/** Each change's names, and each view's words, made once: they are weighed often. */
const NAMES = new WeakMap();
const WORDS = new WeakMap();

/**
 * What of an opened pull request is its author's text, for what she is given to be weighed against: the names of its
 * files, in the project's form and the repository's, and its title and description as the brief gives them.
 *
 * @param {import("./pulls.js").Opened} open
 * @param {number} [now] when the brief is read, for its dates in words
 * @returns {import("../spoken.js").Theirs}
 */
export function theirsOf(open, now = Date.now()) {
  let words = WORDS.get(open.view);
  if (!words) {
    words = theirWords([clean(open.view.title, now), cutOf(clean(open.view.body, now).trim()).text]);
    WORDS.set(open.view, words);
  }
  let names = NAMES.get(open.change);
  if (!names) {
    const paths = [];
    for (const row of open.change.files) {
      for (const [path, shown] of [[row.path, row.shown], [row.from, row.fromShown]]) {
        if (path !== undefined) paths.push(path, shown ?? `${open.prefix}${path}`);
      }
    }
    names = theirNames(paths);
    NAMES.set(open.change, names);
  }
  return { names, words };
}

/** A description at most `DESCRIPTION_MAX` long, cut at a line's end where one is near; and whether it was cut. */
function cutOf(text) {
  if (text.length <= DESCRIPTION_MAX) return { text, cut: false };
  const head = text.slice(0, DESCRIPTION_MAX);
  const end = head.lastIndexOf("\n");
  return { text: end >= DESCRIPTION_MAX - CUT_BACK ? head.slice(0, end) : head, cut: true };
}

/**
 * @typedef {import("./words.js").Checks} Checks
 * @typedef {object} Card what the board shows of an opened pull request (the plan's 1.3)
 */

const NOTE_COUNTS = ["lock", "binary", "large", "secret", "generated"];

/**
 * The card of an opened pull request.
 *
 * @param {object} options
 * @param {number} options.number
 * @param {object} options.view `pr view`'s fields
 * @param {import("./change.js").Change} options.change
 * @param {Checks} options.checks GitHub's checks of the pinned head
 * @param {{base: string, head: string}} options.pin the merge base and the head, as fetched
 * @param {string} options.project the project's name
 * @param {number} options.now
 * @returns {Card}
 */
export function cardOf({ number, view, change, checks, pin, project, now }) {
  const author = personOf(view.author);
  const unread = Object.fromEntries(NOTE_COUNTS.map((note) => [note, change.files.filter((row) => row.note === note).length]));
  const reviews = Array.isArray(view.latestReviews) ? view.latestReviews.length : 0;
  const merges = { MERGEABLE: "clean", CONFLICTING: "conflicts" }[view.mergeable] ?? "unknown";
  const { latest, ...counts } = checks;
  return {
    number,
    title: String(view.title ?? ""),
    author: { shown: author.shown, first: author.first, bot: author.bot },
    draft: Boolean(view.isDraft),
    fork: Boolean(view.isCrossRepository),
    base: { branch: String(view.baseRefName ?? "") },
    head: { branch: String(view.headRefName ?? ""), short: pin.head.slice(0, 7) },
    pin: { base: pin.base, head: pin.head },
    project,
    files: change.totals.files,
    additions: change.totals.in,
    deletions: change.totals.out,
    outside: change.totals.outside,
    kinds: { ...change.totals.kinds },
    grouping: change.grouping,
    groups: change.groups,
    unread,
    checks: { ...counts, line: checksLine(checks, whenOf(latest, now)) },
    review: { decision: String(view.reviewDecision ?? ""), count: reviews, line: reviewLine(view.reviewDecision, reviews) },
    merges: { state: merges, line: mergesLine(view.mergeable) },
    closes: (Array.isArray(view.closingIssuesReferences) ? view.closingIssuesReferences : []).map((issue) => (typeof issue?.title === "string" && issue.title ? issue.title : `issue ${issue?.number}`)),
    body: String(view.body ?? ""),
    updated: whenOf(view.updatedAt, now),
  };
}


/** A branch's name with each `/`-separated part that is the author's login left out: a branch is often named by it. */
const branchOf = (name, login) => {
  const who = String(login ?? "").toLowerCase();
  return String(name ?? "")
    .split("/")
    .map((part) => (who && part.toLowerCase() === who ? LEFT_OUT : part))
    .join("/");
};

/**
 * The brief the model is given when a pull request is opened: the server's facts, then the author's own words, each
 * fenced. Exactly the plan's 1.5.
 *
 * @param {{number: number, view: object, change: import("./change.js").Change, card: Card, now: number}} opened
 * @returns {string}
 */
export function briefOf({ number, view, change, card, now }) {
  const author = personOf(view.author);
  const { totals } = change;
  const facts = [
    card.draft ? "It is a draft." : "It is ready for review.",
    card.fork ? "It comes from someone else's copy of the repository." : "It comes from the team's own repository.",
  ];
  if (author.bot) facts.push("Its author is an automated account.");
  else if (!author.named) facts.push("Its author has no name on GitHub: call them a teammate.");
  const kinds = ["new", "changed", "moved", "gone"].filter((kind) => totals.kinds[kind] > 0).map((kind) => `${totals.kinds[kind]} ${kind}`);
  const all = totals.outside > 0 && totals.outside === totals.files;
  if (totals.files === 0) facts.push("It changes no files.");
  else facts.push(`It changes ${count(totals.files, "file")}${all ? ", none of them in this project's folder" : ""}: ${kinds.join(", ")}; ${count(totals.in, "line")} in and ${totals.out} out.`);
  if (totals.outside > 0 && !all) facts.push(`${totals.outside} of its files ${totals.outside === 1 ? "lies" : "lie"} outside this project's folder.`);
  const inside = change.groups.filter((group) => !group.outside);
  if (!all && inside.length > 0) {
    if (change.grouping === "part") {
      const shown = inside.slice(0, 8).map((group, at) => `${group.name}, ${at === 0 ? count(group.files, "file") : group.files}`);
      const more = inside.length - 8;
      facts.push(`By part of the map: ${shown.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`);
    } else facts.push("By top folder: see the names below.");
  }
  const unread = [
    [card.unread.lock, "lock file", "lock files"],
    [card.unread.binary, "not text", "not text"],
    [card.unread.large, "over 400,000 bytes", "over 400,000 bytes"],
    [card.unread.secret, "with a secret's name", "with a secret's name"],
    [card.unread.generated, "generated", "generated"],
  ].filter(([n]) => n > 0);
  const unreadCount = unread.reduce((sum, [n]) => sum + n, 0);
  if (unreadCount > 0) facts.push(`${count(unreadCount, "file")} can't be read here: ${unread.map(([n, one, many]) => count(n, one, many)).join(", ")}.`);
  facts.push(`${card.review.line}.`, `${card.checks.line}.`, `${card.merges.line}.`, `It was last updated ${card.updated}.`);
  if (totals.files > LARGE) facts.push("This is a large pull request: walk it a part at a time, starting with the part the person picks.");

  const words = [];
  if (author.named) words.push(`Author: ${author.first}`);
  words.push(`Title: ${clean(view.title, now)}`, `Branch: ${clean(branchOf(view.headRefName, view.author?.login), now)} into ${clean(view.baseRefName, now)}`);
  if (card.closes.length > 0) words.push(`Closes: ${card.closes.map((title) => clean(title, now)).join("; ")}`);
  if (change.grouping === "folder" && inside.length > 0) words.push(`Top folders: ${inside.map((group) => group.name).join(", ")}`);
  if (totals.outside > 0) {
    const under = [];
    for (const row of change.files) {
      if (!row.outside) continue;
      const first = row.shown.includes("/") ? row.shown.split("/")[0] : "the repository's top";
      if (!under.includes(first)) under.push(first);
    }
    words.push(`Outside this project's folder, under: ${under.join(", ")}`);
  }
  const body = cutOf(clean(view.body, now).trim());
  const description = body.text === "" ? "Its description is empty." : fenced(body.text, FENCE.author(author.first));
  return [
    `Pull request ${number} is open on the board, pinned to its latest commit as it was fetched just now.`,
    "",
    "The server's facts:",
    ...facts.map((fact) => `- ${fact}`),
    "",
    fenced(words.join("\n"), FENCE.author(author.first)),
    "",
    description,
    ...(body.cut ? ["The description is cut here; the rest is on the board."] : []),
    "",
    "Read the change with read_change before you tell any of it.",
    // Read just before the model answers: its first answer is short, and the rest waits to be asked for.
    "Your first answer about a pull request is at most three short sentences, about forty words: who made it and what it does; how big it is and what GitHub's checks say; the offer of the story. What else this brief holds (that it does not merge cleanly, that it is a draft, what the author says was not verified) is said when asked, or at the last stop.",
  ].join("\n");
}
