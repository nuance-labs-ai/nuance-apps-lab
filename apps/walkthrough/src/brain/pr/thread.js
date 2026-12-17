/**
 * A thread's pull requests: which repository, the one open on its page as its session started, the one the thread
 * has open now, and what its model was given of it. This is the one owner of that state: the tools, the walk and the
 * turn read it, and change it only through the verbs here. Paths are in the project's form (`paths.js`).
 */

/**
 * @typedef {{open: import("./pulls.js").Opened|null, read: Set<string>, parts: Set<string>, whole: Set<string>, lit: Set<string>}} Kept
 *   what the thread knew of its pull request at one moment, to be put back
 */

export class Pull {
  /** @type {import("./pulls.js").Opened|null} */
  #open = null;

  /**
   * @param {{owner: string, name: string}} repo
   * @param {number|null} start the pull request open on the thread's page as its session started
   */
  constructor(repo, start) {
    /** @type {{owner: string, name: string}} */
    this.repo = repo;
    /** @type {number|null} */
    this.start = start;
    // `open` is read like the sets below; only `opened` and `putBack` change it.
    Object.defineProperty(this, "open", { enumerable: true, get: () => this.#open });
    /** @type {ReadonlySet<string>} each hunk returned to the model, as `<row path>#<n>`: a hunk longer than one call, once all its parts were */
    this.read = new Set();
    /** @type {ReadonlySet<string>} each part of such a hunk returned, as `<row path>#<n>/<part>` */
    this.parts = new Set();
    /** @type {ReadonlySet<string>} each row whose every hunk was returned, or that was read whole at a side */
    this.whole = new Set();
    /** @type {ReadonlySet<string>} each row a stop with a side lit */
    this.lit = new Set();
    Object.freeze(this);
  }

  /**
   * The thread opened `one`, pinned to its head: nothing of it is read yet.
   *
   * @param {import("./pulls.js").Opened} one
   */
  opened(one) {
    this.#open = one;
    for (const set of [this.read, this.parts, this.whole, this.lit]) set.clear();
  }

  /**
   * Part `part` of `parts` of hunk `n` of a row was given to the model; the hunk is read once every part was.
   *
   * @param {string} path the row's path
   * @param {number} n
   * @param {number} [part]
   * @param {number} [parts]
   */
  hunkRead(path, n, part = 1, parts = 1) {
    const key = `${path}#${n}`;
    if (parts === 1) return void this.read.add(key);
    this.parts.add(`${key}/${part}`);
    if (Array.from({ length: parts }, (_, at) => `${key}/${at + 1}`).every((one) => this.parts.has(one))) this.read.add(key);
  }

  /** A row was given whole: every hunk of it, or the whole file at a side. */
  wholeRead(path) {
    this.whole.add(path);
  }

  /** Rows a walk's side stops lit. */
  lights(paths) {
    for (const path of paths) this.lit.add(path);
  }

  /**
   * Every file of the open pull request no walk of this pin lit, counted (`pulls.js`'s `notWalked`).
   *
   * @param {{notWalked: (open: import("./pulls.js").Opened, seen: {lit: ReadonlySet<string>, whole: ReadonlySet<string>}) => object}} pulls
   * @returns {object}
   */
  notWalked(pulls) {
    return pulls.notWalked(this.#open, { lit: this.lit, whole: this.whole });
  }

  /** @returns {Kept} what the thread knows now */
  keep() {
    return { open: this.#open, read: new Set(this.read), parts: new Set(this.parts), whole: new Set(this.whole), lit: new Set(this.lit) };
  }

  /**
   * The thread knows what it knew when `kept` was taken.
   *
   * @param {Kept} kept
   */
  putBack(kept) {
    this.#open = kept.open;
    for (const name of /** @type {const} */ (["read", "parts", "whole", "lit"])) {
      this[name].clear();
      for (const one of kept[name]) this[name].add(one);
    }
  }
}

/**
 * A thread's pull requests as its session gives them (`pulls.js`'s `threadPulls`), or `null` for a thread of none.
 *
 * @param {{repo: {owner: string, name: string}, start?: number|null}|null} given
 * @returns {Pull|null}
 */
export const pullOf = (given) => (given ? new Pull(given.repo, given.start ?? null) : null);
