/**
 * The record's mirror in a started project's folder, `.walkthrough/brief.md`:
 * "The story so far" in plain Markdown, in the board's words, for the
 * person's own editor. The server writes it at the go-ahead, as each step is
 * kept and as the record changes, through the folder's own whole write (no
 * link followed, a draft renamed into place), and never reads it back: the
 * record in the data folder is what is kept.
 *
 * Git is told to pass it over, in the project's own `.git/info/exclude`
 * (never committed, and the person's to read), and a step's add leaves the
 * folder out whatever the project's own ignore files say: so it is never committed,
 * never listed for the model or the page, never served by the listener, never
 * "Your own edits", and never in the way of a going back. The path rule
 * refuses the folder to the model besides.
 */
import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { BUILD } from "../../make/words.js";
import { storyOf } from "../../make/story.js";

/** The folder the mirror stands in, from the project's top: no step ever holds it (`git.js`). */
export const MIRROR_FOLDER = ".walkthrough";
/** Where the mirror stands, from the project's top. */
export const MIRROR = `${MIRROR_FOLDER}/brief.md`;

/** Where git is told what a checkout passes over, and the line that passes over the mirror's folder. */
const EXCLUDE = ".git/info/exclude";
const PASSED = "/.walkthrough/";

/** What the mirror says of itself under its heading. */
export const MIRROR_NOTE = "The story so far, as Walkthrough keeps it. Walkthrough writes this file and never reads it back: what you change here changes nothing.";

/** One line of the story as Markdown: its label, its words (in quotes when the person said them), what stands beside. */
function lineOf(line) {
  const words = line.quoted ? `“${line.text}”` : line.text;
  const beside = [line.said, line.changed && line.was ? `${line.changed}, was “${line.was}”` : "", line.why].filter(Boolean);
  return `- ${line.label ? `${line.label}: ` : ""}${words}${beside.length > 0 ? ` (${beside.join("; ")})` : ""}`;
}

/**
 * The mirror's text, from the story's facts.
 *
 * @param {import("../../make/story.js").Facts} facts
 * @param {number} now
 * @returns {string}
 */
export function mirrorOf(facts, now) {
  // A file is read on another day than it was written: every day in it is a date.
  const { title, sections } = storyOf(facts, { now, dates: true });
  const parts = [`# ${facts.project.name}`, MIRROR_NOTE, `## ${title}`];
  if (sections.length === 0) parts.push(BUILD.noSteps);
  for (const section of sections) parts.push(`### ${section.head}`, section.lines.map(lineOf).join("\n"));
  return `${parts.join("\n\n")}\n`;
}

/**
 * The mirror of one project: written one at a time, the newest asked for last; a write asked while one runs is
 * done once after it.
 *
 * @param {object} options
 * @param {{root: string, read: (path: string) => Promise<string|null>, write: (path: string, text: string) => Promise<unknown>}} options.disk
 *   the project's folder (`disk.js`)
 * @param {() => Promise<import("../../make/story.js").Facts>} options.facts the story's facts as they stand
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createMirror({ disk, facts, now = Date.now, log = console }) {
  let writing = Promise.resolve();
  let asked = false;
  let passed = false;

  /** Git passes the mirror's folder over: the line is added to the checkout's own list once, and nothing else is changed. */
  async function passOver() {
    if (passed) return;
    const there = await lstat(join(disk.root, EXCLUDE)).catch(() => null);
    const listed = there ? await disk.read(EXCLUDE) : "";
    // A list that is there but cannot be read as text is left as it is: the mirror is then not written.
    if (listed === null) throw new Error("the checkout's list of what git passes over could not be read");
    if (!listed.split("\n").some((line) => line.trim() === PASSED)) await disk.write(EXCLUDE, `${listed}${listed === "" || listed.endsWith("\n") ? "" : "\n"}${PASSED}\n`);
    passed = true;
  }
  return {
    /** Write the mirror again; the promise settles once what stands is on the disk, or could not be. Never rejects. */
    write() {
      if (asked) return writing;
      asked = true;
      writing = writing.then(async () => {
        asked = false;
        try {
          await passOver();
          await disk.write(MIRROR, mirrorOf(await facts(), now()));
        } catch (error) {
          log?.error?.(`a project's mirror could not be written: ${error instanceof Error ? error.message : String(error)}`);
        }
      });
      return writing;
    },
    /** Every write asked for so far, done. */
    get written() {
      return writing;
    },
  };
}
