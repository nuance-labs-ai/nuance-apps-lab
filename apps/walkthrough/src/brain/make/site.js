/**
 * What one making thread writes in: its started project, once there is one,
 * and the text of each file as its model last read or wrote it there.
 *
 * A thread of a call on the page for something new has no project until the
 * person's go-ahead starts one (`routes.js`), and until then its hold stands:
 * every write is refused. A thread opened on a project that was started
 * already has it from the start. The thread is its one owner; the writing
 * tools (`writing.js`) read it and record what the model read.
 *
 * What the model read is kept with the project's count of goings back
 * (`change.js`): a file read before the project went back is not known,
 * whatever it holds now, until it is read again.
 */
import { createHash } from "node:crypto";

/** The hash a file's text is known by. */
export const hashOf = (text) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * @typedef {object} Place a started project as a making thread writes in it
 * @property {import("./marks.js").Mark} mark
 * @property {import("../projects.js").Project} project its code, read through the reading tools
 * @property {ReturnType<import("./change.js").createBench>} bench
 * @property {ReturnType<import("./disk.js").createDisk>} disk
 * @property {ReturnType<import("./git.js").createGit>} git
 * @property {ReturnType<import("./steps.js").createSteps>} steps
 * @property {ReturnType<import("./record.js").createRecord>} record what the project keeps of its calls
 * @property {ReturnType<import("./mirror.js").createMirror>} mirror the record's mirror in the project's folder
 */

/**
 * @param {Place|null} [place] the project, for a thread opened on one that was started already
 */
export function createSite(place = null) {
  /** @type {Place|null} */
  let here = place;
  /** A go-ahead is starting the project: a second waits for nothing and is refused. */
  let starting = false;
  /** Each file's text as the model last read or wrote it, by path, as its hash and the goings back counted then. */
  const seen = new Map();
  /** The goings back the model has been told of. */
  let toldOf = 0;
  /** The person stopped the thread's last turn, or held it before it wrote: nothing of it is kept. */
  let unkept = false;
  const era = () => here?.bench?.era ?? 0;
  return {
    /** @returns {Place|null} */
    get place() {
      return here;
    },
    /** The go-ahead's: nothing may be written until there is a project. */
    get held() {
      return here === null;
    },
    /**
     * The go-ahead claims the thread before it starts anything, at once: `false` when it has its project already or
     * another go-ahead holds it. The claim ends with `bind`, or with `release` when nothing was started.
     */
    claim() {
      if (here || starting) return false;
      starting = true;
      return true;
    },
    /** The go-ahead that claimed the thread started nothing. */
    release() {
      starting = false;
    },
    /**
     * The project the person's go-ahead started: the thread writes there from its next turn on.
     *
     * @param {Place} place
     */
    bind(place) {
      if (here) throw new Error("this thread has its project already");
      here = place;
      starting = false;
    },
    /** The model read or wrote `text` at `path`. */
    saw(path, text) {
      seen.set(path, { hash: hashOf(text), era: era() });
    },
    /** The model moved the file it knew at `from`, or took it away (`to` null). */
    moved(from, to) {
      const known = seen.get(from);
      seen.delete(from);
      if (to !== null && known !== undefined) seen.set(to, known);
    },
    /** What the model read, by path, as the hash of the text it read. */
    *read() {
      for (const [path, known] of seen) yield [path, known.hash];
    },
    /** The goings back the model has been told of. */
    toldEra() {
      return toldOf;
    },
    /** The model was told of the goings back up to `count`. */
    told(count) {
      toldOf = count;
    },
    /** The person stopped the turn that just ended, or held it before it wrote: nothing of it is kept. */
    stopped() {
      unkept = true;
    },
    /** Whether the last turn was stopped and its next turn has not been told so; told once. */
    takeStopped() {
      const was = unkept;
      unkept = false;
      return was;
    },
    /**
     * Whether the model knows `text` as the file at `path` stands: `unread` when it never read it, `changed` when
     * it read it as it was before, `back` when it read it before the project went back, `known` when it reads as it
     * last did.
     *
     * @param {string} path
     * @param {string} text
     * @returns {"unread"|"changed"|"back"|"known"}
     */
    knows(path, text) {
      const known = seen.get(path);
      if (known === undefined) return "unread";
      if (known.era !== era()) return "back";
      return known.hash === hashOf(text) ? "known" : "changed";
    },
  };
}
