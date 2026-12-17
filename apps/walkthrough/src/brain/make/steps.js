/**
 * The server's account of a started project's steps, kept in its data folder
 * (`steps/<id>.json`), never in the project: what each step was (started,
 * built, a change, held, cut off, the person's own edits, a going back), its title, the
 * files it touched, the plan with each thing's state as the step left it,
 * the model's report, and why it ended early if it did. Git keeps the files
 * (`git.js`); this keeps what git cannot be trusted to: the folder is
 * anyone's to edit, the data folder is the server's.
 *
 * A step is numbered from 1, the project's start. A commit in the project's
 * history that the server did not make (the person's own, in a terminal) is
 * listed beside them when they are read back, as `outside`.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const KINDS = Object.freeze(["started", "built", "change", "held", "cut", "edits", "back"]);

/**
 * @typedef {{path: string, kind: "new"|"changed"|"moved"|"gone", from?: string}} Touched
 * @typedef {object} Step
 * @property {number} n
 * @property {string} commit
 * @property {string} title
 * @property {"started"|"built"|"change"|"held"|"cut"|"edits"|"back"} kind
 * @property {Touched[]} files
 * @property {import("./plan.js").Plan} plan the plan as this step left it
 * @property {import("./parts.js").Parts} [parts] which of the plan's things each file builds, as this step left them
 * @property {{how: "undo"|"bring"|"to", to: number|null, from: number|null, title: string}} [back] for a going back:
 *   the step whose files it has (`to`), the step that was last (`from`), and what it took back or brought back
 * @property {import("./account.js").Account} [account] for a change that wrote: what it reached, and what people read
 * @property {number} at
 * @property {string} [why] for a step cut off: `ended` (the call or the page let go), `time`, `error`, `server`
 * @property {object} [report] the model's report of the change
 */

/**
 * @param {object} options
 * @param {string} options.data the server's data folder
 * @param {string} options.id the project's id
 * @param {(step: Step) => void} [options.added] told each step once it is kept on the disk
 * @param {{error?: Function}} [options.log]
 */
export function createSteps({ data, id, added = () => {}, log = console }) {
  const folder = join(data, "steps");
  const file = join(folder, `${id}.json`);
  /** @type {Step[]|null} */
  let steps = null;
  let saving = Promise.resolve();

  async function load() {
    if (steps) return steps;
    try {
      const list = JSON.parse(await readFile(file, "utf8"))?.steps;
      steps = Array.isArray(list) ? list.filter((step) => step && Number.isInteger(step.n) && typeof step.commit === "string") : [];
    } catch {
      steps = [];
    }
    return steps;
  }

  function save() {
    const text = `${JSON.stringify({ steps }, null, 2)}\n`;
    saving = saving.then(async () => {
      try {
        await mkdir(folder, { recursive: true });
        const draft = `${file}.${process.pid}.draft`;
        await writeFile(draft, text);
        await rename(draft, file);
      } catch (error) {
        log?.error?.(`a project's steps could not be kept on disk: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return saving;
  }

  return {
    /** @returns {Promise<Step[]>} the steps, the first first */
    async list() {
      return [...(await load())];
    },
    /** @returns {Promise<Step|null>} */
    async last() {
      const all = await load();
      return all[all.length - 1] ?? null;
    },
    /**
     * Keep a step, numbered after the last.
     *
     * @param {Omit<Step, "n">} step
     * @returns {Promise<Step>}
     */
    async add(step) {
      const all = await load();
      const kept = { n: (all[all.length - 1]?.n ?? 0) + 1, ...step };
      all.push(kept);
      await save();
      added(kept);
      return kept;
    },
    /**
     * The steps beside the history git has, the last first: each commit HEAD comes from is the server's step, or
     * a commit made outside it.
     *
     * @param {import("./git.js").Logged[]} logged `git.log()`
     * @returns {Promise<(Step|{kind: "outside", commit: string, title: string, at: number})[]>}
     */
    async joined(logged) {
      const all = await load();
      const byCommit = new Map(all.map((step) => [step.commit, step]));
      return logged.map((one) => byCommit.get(one.commit) ?? { kind: "outside", commit: one.commit, title: one.title, at: one.at });
    },
  };
}
