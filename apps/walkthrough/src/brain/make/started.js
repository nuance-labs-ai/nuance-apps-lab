/**
 * The projects this server started, as it runs: each one's mark, looked at
 * again before it is trusted, and what the server holds of each while it
 * runs (its history, its folder, its steps, its bench, its made page's
 * listener), made when first asked for and kept for as long as the server
 * runs: one of each a project, whatever thread or tab asks. Its record
 * (`record.js`) and the record's mirror in its folder (`mirror.js`) are
 * among them.
 *
 * A mark is trusted for a few seconds after it was looked at: a page that
 * reads a project's files asks for the project with each, and the look
 * runs git.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { createBench } from "./change.js";
import { createDisk } from "./disk.js";
import { createGit } from "./git.js";
import { createMirror } from "./mirror.js";
import { createRecord, factsFor } from "./record.js";
import { createSteps } from "./steps.js";

/** How long a mark that was looked at is trusted. */
const TRUSTED_MS = 5_000;

/**
 * @param {object} options
 * @param {ReturnType<import("./marks.js").createMarks>} options.marks
 * @param {string} [options.data] the server's data folder: each project's steps and the note of an open change
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createStarted({ marks, data = "", now = Date.now, log = console }) {
  /** @type {Map<string, {at: number, mark: import("./marks.js").Mark|null}>} */
  const looked = new Map();
  /** @type {Map<string, import("./site.js").Place>} */
  const places = new Map();

  async function find(id) {
    const seen = looked.get(id);
    if (seen && now() - seen.at < TRUSTED_MS) return seen.mark;
    const mark = await marks.get(id);
    const held = mark && (await marks.verify(mark)).ok ? mark : null;
    looked.set(id, { at: now(), mark: held });
    return held;
  }

  /**
   * What the server holds of a started project: the same each time it is asked for.
   *
   * @param {import("./marks.js").Mark} mark a mark `find` gave
   * @param {import("../projects.js").Project|null} project the project, as `projects.named` gives it; `null` until a
   *   page names it
   * @returns {import("./site.js").Place}
   */
  function placeOf(mark, project) {
    const known = places.get(mark.id);
    if (known && known.mark.path === mark.path && known.mark.root === mark.root) {
      known.project = project;
      return known;
    }
    // Every write asks again whether the folder is the one the mark names (`git.certain`, `disk.write`).
    const git = createGit(mark.path, { mark });
    const disk = createDisk(mark.path, mark);
    // The mirror in the project's folder is written again as each step is kept and as the record changes.
    let mirror = null;
    const steps = createSteps({ data, id: mark.id, log, added: () => mirror?.write() });
    const record = createRecord({ data, id: mark.id, steps, saved: () => mirror?.write(), now, log });
    mirror = createMirror({ disk, facts: () => factsFor(place), now, log });
    const place = { mark, project, git, disk, steps, record, mirror, bench: createBench({ project: mark, data, git, disk, steps, now, log }) };
    places.set(mark.id, place);
    return place;
  }

  return {
    marks,
    find,
    placeOf,
    /** A mark just written, trusted at once. @param {import("./marks.js").Mark} mark */
    know(mark) {
      looked.set(mark.id, { at: now(), mark });
    },
    /** The places made so far, by id: each one's bench and listener. */
    get places() {
      return places;
    },
    /**
     * As the server starts: every change a server that died left open is kept as a step "Cut off".
     *
     * @returns {Promise<number>} how many
     */
    async recover() {
      let notes;
      try {
        notes = (await readdir(join(data, "changes"))).filter((name) => /^[0-9a-f]{12}\.json$/.test(name));
      } catch {
        return 0;
      }
      let kept = 0;
      for (const name of notes) {
        const id = name.slice(0, 12);
        const mark = await find(id);
        if (!mark) continue;
        try {
          // Its code is given when a page first names the project; the bench needs none to keep a step.
          if (await placeOf(mark, null).bench.recover()) kept += 1;
        } catch (error) {
          log?.error?.(`a change left open could not be kept: ${error instanceof Error ? error.detail || error.message : String(error)}`);
        }
      }
      return kept;
    },
  };
}
