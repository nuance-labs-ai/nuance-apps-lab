/**
 * What the board says of a pull request: the sheet's field, the card, the
 * map's line, the change view, the last stop of a walk of the change, and the
 * phone's line. The server words its own lines (the checks, the review, the
 * merges, its refusals); the board prints those as they come, and every other
 * word of a pull request on the page is written here, once.
 *
 * Nothing here names a person by a pronoun: a person is their name, or the
 * pull request is "this pull request".
 */
// The server's own words for a note: change.js, which the page cannot load, takes them from the same place.
import { NOTE_WORDS } from "../brain/pr/words.js";
import { count } from "../names.js";

/** A word with its first letter raised. */
const raised = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a note of the change index says a file is, where the board says why it was not read. */
export const NOTES = NOTE_WORDS;

/** The words of a file's kind in the change. */
export const KINDS = Object.freeze({ new: "new", changed: "changed", moved: "moved", gone: "gone" });

export const PR = Object.freeze({
  // The sheet's field.
  label: "Pull request",
  placeholder: "its number",
  open: "Open",
  openPr: "Open pull request",
  opening: "Opening…",
  upstream: "From this project's upstream remote.",
  // Where the card stands.
  fetching: "Fetching the change",
  /** Under the Open button, when the server gave no sentence of its own. */
  unreached: "The page couldn't reach its server. Check that it is running, then try again.",
  unclear: "GitHub didn't answer as expected.",
  unopened: (n) => `Pull request ${n}`,
  /** The line said when GitHub's head of the pull request moved since it was read. */
  moved: (first) => `${raised(first)} pushed again since this was read. Open it again to read the new one.`,
  phone: "The pull request is on the main screen",
  // The card.
  heading: (n) => `Pull request ${n}`,
  draft: "Draft",
  fork: "From someone else's copy",
  closes: (titles) => `Closes: ${titles.join("; ")}`,
  updated: (when) => `Updated ${when}`,
  words: (shown) => `In ${shown}'s words`,
  noBody: "No description",
  // The map.
  outsideMap: (k) => `${k.toLocaleString("en-US")} more outside this folder`,
  // The change view.
  before: "Before",
  now: "Now",
  sides: "Before · Now",
  notRead: (note) => `not read: ${NOTES[note] ?? note}`,
  onlyBefore: "Only Before: this file is gone",
  movedOnly: "Moved, with no change to its lines.",
  readingFile: "Reading this file's change…",
  fileUnread: "This file's change couldn't be read.",
  // The last stop.
  says: "What it says and what it does",
  found: "Found in the change",
  notFound: "Not found",
  reading: "our reading",
  untested: "Not tested",
  notWalked: (left) => `Not walked: ${count(left, "file")}`,
  read: "read whole but not walked",
  outside: "outside this project's folder",
});

/**
 * The card's size line: how many files, how many of them lie outside the project's folder (only when any
 * does; "none of them in" it when every one does), and the lines in and out.
 *
 * @param {{files: number, outside: number, additions: number, deletions: number, project: string}} card
 * @returns {string}
 */
export function sizeLine({ files, outside, additions, deletions, project }) {
  const among = outside > 0 && outside === files ? `, none of them in ${project}` : outside > 0 ? `, ${outside.toLocaleString("en-US")} of them outside ${project}` : "";
  return `${count(files, "file")}${among}, ${count(additions, "line")} in and ${deletions.toLocaleString("en-US")} out`;
}

/**
 * The card's line of its branches: the head's into the base's, and the head's seven characters.
 *
 * @param {{base: {branch: string}, head: {branch: string, short: string}}} card
 */
export const branchLine = ({ base, head }) => `${head.branch} into ${base.branch} · ${head.short}`;

/** A server's line, which ends with no full stop, as the card prints it: with one. */
export const sentence = (line) => (/[.!?]$/.test(line) ? line : `${line}.`);

/** The heading of a group of Not walked, by its kind: a note's words, the group's name, or the two fixed ones. */
export function walkedHeading(group) {
  if (group.kind === "read") return PR.read;
  if (group.kind === "note") return NOTES[group.note] ?? group.name;
  if (group.kind === "outside") return PR.outside;
  return group.name;
}

/** The dev log's lines of a pull request on the page. */
export const DEV = Object.freeze({
  open: (n) => `pr open ${n}`,
  card: "pr card",
  change: (files, parts) => `pr change: ${count(files, "file")} in ${count(parts, "part")}`,
  stop: (k, side) => `pr stop ${k}: ${side}`,
});
