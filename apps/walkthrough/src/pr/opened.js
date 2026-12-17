/**
 * The pull request the page has open: which one, whether its card is on
 * the way, the card the server sent, and whether GitHub's head moved since
 * it was read.
 *
 * It opens in three ways, each through the server's one function: the
 * sheet's field (which then visits the pull request's address), the Open
 * button on an address that names one not opened here, and her partner's
 * `open_pull_request` in a call, whose events reach the page as the call's
 * do. An address that names one asks the server once whether it has it open;
 * no request of the page's ever has the server fetch a change but a press of
 * the person's.
 *
 * While the card shows, the server is asked at most once a minute whether
 * the head moved. A moved head is said, and nothing else moves: the card and
 * the walk's stops stay on the commit they were read at, until it is opened
 * again.
 *
 * It owns that state, and tells whoever draws it of each change.
 */
import { cardOf } from "./pulls.js";
import { DEV, PR } from "./words.js";

/** How often the page asks whether the head moved, while the card shows. */
export const MOVED_MS = 60_000;
/** The most pages of the index the page reads for its list: 200 rows a page, past every pull request GitHub serves whole. */
const PAGES_MAX = 40;
/** The tool her partner opens a pull request with. */
const OPEN_TOOL = "open_pull_request";

/**
 * @typedef {import("./card.js").Shown} Shown
 */

/**
 * @param {object} options
 * @param {ReturnType<typeof import("./pulls.js").createPulls>} options.pulls
 * @param {{pr: number|null, withPr: (number: number) => void}} options.project the page's project: the pull
 *   request its address names, and the way to write one into it
 * @param {(shown: Shown) => void} [options.onChange]
 * @param {(line: string) => void} [options.log] the dev log
 * @param {typeof globalThis.setInterval} [options.setInterval]
 * @param {typeof globalThis.clearInterval} [options.clearInterval]
 */
export function createOpened({ pulls, project, onChange = () => {}, log = () => {}, setInterval: every = globalThis.setInterval, clearInterval: stop = globalThis.clearInterval }) {
  /** @type {Shown} */
  let shown = { number: null, phase: "unopened", card: null, moved: false, why: "" };
  /** The card shown before an opening began: an opening that fails gives its place back. */
  let before = null;
  let timer = null;
  /** Which opening is the latest: an answer to an older one is let go. */
  let asked = 0;
  /** The rows of the open pull request's index, read once per pinned head. */
  let rowsRead = { head: "", rows: null };

  function set(next) {
    shown = { ...shown, ...next };
    if (shown.phase === "open") watch();
    else unwatch();
    onChange(shown);
  }

  function watch() {
    if (timer !== null || shown.moved) return;
    timer = every(async () => {
      const number = shown.number;
      const said = await pulls.card(number);
      // Only the head's move is taken: the card stays the one the stops were made on.
      if (said.ok && said.open && said.moved && shown.number === number && shown.phase === "open") {
        unwatch();
        set({ moved: true });
      }
    }, MOVED_MS);
  }

  function unwatch() {
    if (timer === null) return;
    stop(timer);
    timer = null;
  }

  /** A card arrived: the page shows it and its address names it. */
  function opened(number, card) {
    project.withPr(number);
    before = null;
    log(DEV.card);
    log(DEV.change(card.files, card.groups.length));
    set({ number, phase: "open", card, moved: false, why: "" });
  }

  /** An opening began: its card's place says the change is being fetched. */
  function fetching(number) {
    if (shown.phase === "open") before = shown;
    log(DEV.open(number));
    unwatch();
    set({ number, phase: "fetching", card: null, moved: false, why: "" });
  }

  /** An opening failed: the card shown before comes back; with none, the number and its Open button, and why. */
  function failed(number, why) {
    if (before) {
      const back = before;
      before = null;
      return set(back);
    }
    set({ number, phase: "unopened", card: null, moved: false, why });
  }

  return {
    /** What the card's place shows now. */
    shown: () => shown,
    /** The card on the board, `null` while none is. */
    card: () => (shown.phase === "open" ? shown.card : null),
    /**
     * The page's address named a pull request: the server says whether it has it open, and its card if so. It
     * fetches nothing.
     */
    async load() {
      const number = project.pr;
      if (number === null) return;
      const said = await pulls.card(number);
      if (shown.number !== null && shown.number !== number) return;
      if (said.ok && said.open) return opened(number, said.card);
      // With pull requests off the page shows nothing of them; otherwise the number, and the way to open it.
      if (!said.ok && said.code === "off") return;
      set({ number, phase: "unopened", card: null, moved: false, why: said.ok ? "" : said.why });
    },
    /** The Open button: the server fetches the change and answers its card. */
    async open(number) {
      const mine = ++asked;
      fetching(number);
      const said = await pulls.open(number);
      if (mine !== asked) return;
      if (said.ok) opened(number, said.card);
      else failed(number, said.why || (said.status === 0 ? PR.unreached : PR.unclear));
    },
    /**
     * One of a question's events: her partner's `open_pull_request`, from its start to its card or its
     * failure.
     *
     * @param {object} event
     */
    take(event) {
      if (event.type === "tool" && event.state === "start" && event.name === OPEN_TOOL && Number.isInteger(event.detail?.number)) {
        asked += 1;
        return fetching(event.detail.number);
      }
      if (event.type !== "pr") return;
      asked += 1;
      const card = event.op === "done" ? cardOf(event.card) : null;
      if (card) opened(card.number, card);
      else if (event.op === "failed") failed(event.number, typeof event.why === "string" ? event.why : "");
    },
    /**
     * Every row of the open pull request's index, a page at a time; `[]` while none is open or nothing could be
     * read.
     *
     * @returns {Promise<object[]>}
     */
    async rows() {
      const card = shown.phase === "open" ? shown.card : null;
      if (!card) return [];
      if (rowsRead.head === card.pin.head && rowsRead.rows) return rowsRead.rows;
      const rows = [];
      let failed = false;
      for (let page = 1; page <= PAGES_MAX; page++) {
        const said = await pulls.page(card.number, page);
        failed = !said.ok;
        if (failed) break;
        rows.push(...said.page.rows);
        if (page >= said.page.pages) break;
      }
      // Kept only when no page failed: a list that could not be read is asked again next time.
      if (shown.card === card && !failed) rowsRead = { head: card.pin.head, rows };
      return rows;
    },
    /** The rows of the open pull request's index read so far: `[]` until they are. */
    rowsNow: () => (shown.phase === "open" && rowsRead.head === shown.card.pin.head ? (rowsRead.rows ?? []) : []),
    /** A file's hunks in the open pull request, by its row's `path`; `null` when none could be read. */
    async file(path) {
      if (shown.phase !== "open") return null;
      const said = await pulls.file(shown.card.number, path);
      return said.ok ? said.file : null;
    },
    /**
     * A side of a file of the open pull request whole, at a pinned head: the card's, or `head` (a walk's).
     *
     * @param {"before"|"now"} side
     * @param {string} path
     * @param {string|null} [head]
     * @returns {Promise<string|null>}
     */
    async read(side, path, head = null) {
      const number = shown.card?.number ?? shown.number;
      if (number === null) return null;
      const said = await pulls.read(number, head ?? shown.card?.pin.head ?? null, side, path);
      return said.ok ? said.text : null;
    },
    /** The page is let go: nothing asks the server any more. */
    close: unwatch,
  };
}
