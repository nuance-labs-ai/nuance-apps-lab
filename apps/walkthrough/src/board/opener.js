/**
 * The sheet that opens a project: a field for a folder on this computer
 * with its Open button, then the projects opened before and the folders the
 * server found, each a row with the project's name and where it is.
 *
 * It lies over the board alone, a solid sheet on glass, and never over the
 * persona's picture. While it is open it holds the keyboard's focus; Escape,
 * its Close button and a press outside it close it, and the focus goes back
 * to what opened it, unless the press put it somewhere else (`sheet.js`).
 *
 * Choosing a row is a visit to that project's address, and so is a folder
 * the server takes: the page that loads is that project's. A folder the
 * server refuses stays in the field, with the server's sentence under it.
 *
 * Where the server reads the pull requests of the project on the board, its
 * row holds a field for one by its number, with its own Open button: a
 * pull request the server opens is a visit to its address. Where something
 * the server needs for them is missing, the row says the server's sentence
 * in the field's place; where pull requests are off, it says nothing of them.
 *
 * The sheet keeps what it was last told of the projects, and whether it is
 * open. It asks the server nothing itself: how a folder or a pull request is
 * opened and what a project's address is are handed to it.
 */
import { holdPlace } from "../pagescale.js";
import { isNumber } from "../pr/number.js";
import { PR } from "../pr/words.js";
import { openProblem } from "../sentences.js";
import { createSheet } from "./sheet.js";

/** @typedef {import("../project.js").Project} Project */
/** @typedef {import("../project.js").Listing} Listing */
/** @typedef {import("../project.js").Opened} Opened */

/**
 * @typedef {{address: () => string, words: () => {name: string, note: string}, here: boolean}} Fresh the sheet's
 *   first row, which leads to the page for something new: where that page is, the row's words for the persona now
 *   picked, and whether this page is that page: the row is then the one on the board, and every project's leads
 */

/** What the line under the field says when Open is pressed with nothing typed. */
const EMPTY = "Type where the folder is, like ~/Documents/my-project.";
/** What the line under the pull request's field says of what is not a number: the server's own sentence for it. */
const NOT_A_NUMBER = "A pull request is named by its number.";
/** A refusal of a pull request with no sentence of the server's: one it did not reach, and one it did not word. */

/**
 * @typedef {object} Pulls how the sheet opens a pull request of the project on the board
 * @property {() => Promise<{ready: true, upstream: boolean}|{ready: false, code: string, why: string}|null>} ready
 *   whether the server reads them for it; `null` where pull requests are off
 * @property {(number: number) => Promise<{ok: true}|{ok: false, status: number, why: string}>} open has the
 *   server open one
 * @property {(number: number) => void} opened goes to the address of one the server opened
 */

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
/**
 * @typedef {{project: Project, here: boolean}} Row one row of the sheet: a project, and whether it is the one
 *   on the board, which is marked and leads nowhere
 */

/**
 * The rows of the sheet's two lists, each project once. The project on the board stands first among the
 * recent ones. The server's own project, on a page that shows another, stands next, whichever list the server
 * has it in: it is the way back, and is found there without a search.
 *
 * @param {Listing} said
 * @returns {{recent: Row[], found: Row[]}}
 */
export function rowsOf(said) {
  const seen = new Set([said.current.id]);
  const fresh = (projects) => projects.filter((one) => !seen.has(one.id) && seen.add(one.id));
  const there = (project) => ({ project, here: false });
  const home = said.own ? fresh([said.own]) : [];
  const [recent, found] = [fresh(said.recent), fresh(said.found)];
  return { recent: [{ project: said.current, here: true }, ...[...home, ...recent].map(there)], found: found.map(there) };
}

/**
 * @param {object} options
 * @param {HTMLElement} options.host the board: the sheet lies over it, and takes its place for the keyboard
 *   when what opened the sheet is gone
 * @param {(path: string) => Promise<Opened>} options.open has the server open a folder
 * @param {(project: Project) => string} options.addressOf the address of a project's page
 * @param {(project: Project) => void} options.go visits a project's page
 * @param {Window} [options.page] the window, which says when the page is shown again as it was left
 * @param {Fresh|null} [options.fresh] the row that leads to the page for something new, first in the sheet;
 *   `null` for none
 * @param {Pulls|null} [options.pulls] the pull requests of the project on the board; `null` for none
 * @returns {{ready: () => boolean, shown: () => boolean, set: (said: Listing|null) => void,
 *   show: (from: HTMLElement) => void, close: () => void}}
 *   `ready` is whether the server said this page may open a project. `set` takes what the server says of its
 *   projects. `show` opens the sheet for a press on `from`, which is told that it is open (`aria-expanded`)
 *   and gets the focus back when it closes; while the page may open nothing it does nothing. `close` closes
 *   it; `shown` is whether it is open
 */
export function createOpener({ host, open, addressOf, go, page = window, fresh = null, pulls = null }) {
  /** @type {Listing|null} */
  let said = null;
  /** The folder the server is opening, until it answers: a second press waits for the first. */
  let asking = null;

  // ───────────── the sheet ─────────────

  const title = make("h3", "opener-title", "Open a project");
  title.id = "opener-title";
  const shut = make("button", "btn text small opener-close", "Close");
  shut.type = "button";
  const head = make("div", "opener-head");
  head.append(title, shut);

  const label = make("label", "label", "Folder on this computer");
  label.htmlFor = "opener-path";
  const field = make("input", "field mono opener-path");
  field.id = label.htmlFor;
  field.type = "text";
  field.placeholder = "~/Documents/my-project";
  field.setAttribute("enterkeyhint", "go");
  // It takes a path: nothing in it is a sentence to correct, or a thing the browser has seen typed before.
  field.setAttribute("autocapitalize", "none");
  field.setAttribute("autocorrect", "off");
  field.setAttribute("autocomplete", "off");
  field.spellcheck = false;
  // The button holds both of its labels, one drawn: it is as wide as the longer, whichever it says.
  const send = make("button", "btn opener-go");
  send.type = "submit";
  send.append(make("span", "opener-go-rest", "Open"), make("span", "opener-go-busy", "Opening…"));
  const entry = make("div", "opener-entry");
  entry.append(field, send);
  // Why a folder was not opened: said at once, and read again with the field it is about.
  const problem = make("p", "opener-problem");
  problem.id = "opener-problem";
  problem.setAttribute("role", "alert");
  field.setAttribute("aria-describedby", problem.id);
  const form = make("form", "opener-form");
  form.noValidate = true;
  form.append(label, entry, problem);

  /** One list under its label. */
  const listOf = (id, name) => {
    const over = make("p", "label opener-label", name);
    over.id = id;
    const list = make("ul", "group opener-list");
    list.setAttribute("aria-labelledby", id);
    return { over, list };
  };
  const recent = listOf("opener-recent", "Recent");
  const found = listOf("opener-found", "On this computer");
  const lists = make("div", "opener-lists");
  lists.append(recent.over, recent.list, found.over, found.list);

  // The way to make something new stands first, a row of its own over the field: it opens no folder.
  const starts = make("ul", "group opener-fresh");
  starts.hidden = !fresh;
  starts.setAttribute("aria-label", "Something new");

  // The sheet can be given the focus itself: a finger that opens it is not handed the field, whose keyboard
  // would cover the lists.
  const sheet = make("div", "plate opener-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", title.id);
  sheet.tabIndex = -1;
  sheet.append(head, ...(fresh ? [starts] : []), form, lists);

  const layer = make("div", "glass opener");
  layer.hidden = true;
  layer.append(sheet);
  host.append(layer);
  // The sheet scrolls where it is taller than the board, and the caret is in its field.
  holdPlace(sheet, page);
  /** Whether the sheet is open, and where the keyboard goes while it is. A sheet that shuts asks for nothing any more. */
  const over = createSheet({
    host,
    layer,
    sheet,
    onClose() {
      asking = null;
      busy(false);
      pr?.reset();
    },
  });

  // ───────────── a pull request ─────────────

  const pr = pullField();

  /** The pull request's field, its button and its lines, for the project on the board's row. */
  function pullField() {
    if (!pulls) return null;
    const block = make("div", "opener-pr");
    const label = make("label", "label opener-pr-label", PR.label);
    label.htmlFor = "opener-pr-number";
    const input = make("input", "field mono opener-pr-number");
    input.id = label.htmlFor;
    input.type = "text";
    input.inputMode = "numeric";
    input.placeholder = PR.placeholder;
    input.setAttribute("enterkeyhint", "go");
    input.setAttribute("autocomplete", "off");
    input.spellcheck = false;
    const button = make("button", "btn opener-go opener-pr-go");
    button.type = "submit";
    button.append(make("span", "opener-go-rest", PR.open), make("span", "opener-go-busy", PR.opening));
    button.setAttribute("aria-disabled", "false");
    // The folder's Open is beside it in the sheet: this one says what it opens.
    button.setAttribute("aria-label", PR.openPr);
    const entry = make("div", "opener-entry");
    entry.append(input, button);
    const note = make("p", "opener-pr-note");
    const problem = make("p", "opener-problem opener-pr-problem");
    problem.id = "opener-pr-problem";
    problem.setAttribute("role", "alert");
    input.setAttribute("aria-describedby", problem.id);
    const box = make("form", "opener-pr-form");
    box.noValidate = true;
    box.append(label, entry, note, problem);
    // Where something the server needs is missing, its sentence stands in the field's place.
    const why = make("p", "opener-pr-why");
    why.hidden = true;
    block.append(box, why);

    /** The number being opened, until the server answers. */
    let waiting = null;
    let told = null;
    const refuse = (text) => {
      put(problem, text);
      if (text) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    };
    const busy = (on) => button.setAttribute("aria-disabled", String(on));

    async function submit() {
      if (waiting !== null) return;
      const typed = input.value.trim();
      if (!isNumber(typed)) {
        refuse(NOT_A_NUMBER);
        return input.focus();
      }
      const number = Number(typed);
      waiting = number;
      refuse("");
      busy(true);
      const opened = await pulls.open(number);
      if (waiting !== number) return;
      // One the server opened: the page leaves for its address, and the button says so until it has.
      if (opened.ok) return pulls.opened(number);
      waiting = null;
      busy(false);
      refuse(opened.why || (opened.status === 0 ? PR.unreached : PR.unclear));
      input.focus();
    }
    box.addEventListener("submit", (event) => {
      event.preventDefault();
      void submit();
    });
    input.addEventListener("input", () => refuse(""));

    return {
      block,
      /** Asks the server once whether it reads pull requests here, and draws what it says. */
      ask() {
        told ??= pulls.ready().then((ready) => {
          // With no answer to draw, the sheet asks again the next time it opens.
          if (!ready) told = null;
          if (ready) {
            box.hidden = !ready.ready;
            why.hidden = ready.ready;
            put(why, ready.ready ? "" : ready.why);
            put(note, ready.ready && ready.upstream ? PR.upstream : "");
          }
          return ready;
        });
        return told;
      },
      /** Puts the block under the project on the board's row, where pull requests are not off. */
      async place(item) {
        if (await this.ask()) item.append(block);
      },
      /** A sheet that shuts asks for nothing any more. */
      reset() {
        waiting = null;
        busy(false);
      },
    };
  }

  // ───────────── the rows ─────────────

  /** A project's row: its name over where it is. The one on the board says so and leads nowhere. */
  function rowFor({ project, here }) {
    const row = make(here ? "div" : "a", "cell opener-row");
    const words = make("span", "opener-words");
    // A name is set apart from what stands beside it, whichever way its letters run.
    words.append(make("bdi", "opener-name", project.name));
    if (project.where) words.append(make("bdi", "mono opener-where", project.where));
    row.append(words);
    if (here) {
      row.setAttribute("aria-current", "true");
      row.append(make("span", "pill tint opener-here", "On the board"));
    } else {
      row.href = addressOf(project);
      // The mark that says a row leads somewhere; the stylesheet draws it.
      const leads = make("span", "cell-go");
      leads.setAttribute("aria-hidden", "true");
      row.append(leads);
    }
    const item = make("li");
    item.append(row);
    // The project on the board holds the way to its pull requests.
    if (here && pr && !fresh?.here) void pr.place(item);
    return item;
  }

  /** The row that leads to the page for something new: its name, the sentence under it, and where it leads. */
  function freshRow() {
    const { name, note } = fresh.words();
    const row = make(fresh.here ? "div" : "a", "cell opener-row");
    const words = make("span", "opener-words");
    words.append(make("span", "opener-name", name), make("span", "opener-where", note));
    row.append(words);
    if (fresh.here) {
      row.setAttribute("aria-current", "true");
      row.append(make("span", "pill tint opener-here", "On the board"));
    } else {
      row.href = fresh.address();
      const leads = make("span", "cell-go");
      leads.setAttribute("aria-hidden", "true");
      row.append(leads);
    }
    const item = make("li");
    item.append(row);
    return item;
  }

  function draw() {
    if (fresh) starts.replaceChildren(freshRow());
    const rows = said ? rowsOf(said) : { recent: [], found: [] };
    // On the page for something new the board shows no project: each one's row leads to it.
    if (fresh?.here) rows.recent = rows.recent.map((row) => ({ ...row, here: false }));
    recent.list.replaceChildren(...rows.recent.map(rowFor));
    found.list.replaceChildren(...rows.found.map(rowFor));
    found.over.hidden = found.list.hidden = rows.found.length === 0;
  }

  // ───────────── opening a folder ─────────────

  /** Whether the server is opening a folder: the button says so, and takes no second press. */
  function busy(on) {
    send.setAttribute("aria-disabled", String(on));
    sheet.setAttribute("aria-busy", String(on));
  }

  /** Say under the field why the folder was not opened, or with nothing that there is no such reason. */
  function refuse(text) {
    put(problem, text);
    if (text) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
  }

  async function submit() {
    if (asking) return;
    const path = field.value.trim();
    if (path === "") {
      refuse(EMPTY);
      return field.focus();
    }
    const mine = { path };
    asking = mine;
    refuse("");
    busy(true);
    const opened = await open(path);
    // A sheet that was closed while the server worked asked for nothing any more.
    if (asking !== mine) return;
    // A folder the server took: the page leaves for it, and the button goes on saying so until it has.
    if (opened.ok) return go(opened.project);
    asking = null;
    busy(false);
    refuse(openProblem(opened));
    field.focus();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void submit();
  });
  // What was said of the last try is not true of what is typed now.
  field.addEventListener("input", () => refuse(""));

  // ───────────── open and closed ─────────────

  const close = () => over.close();

  shut.addEventListener("click", close);
  // A page the browser kept and shows again (Back, after a visit to another project) starts with the sheet shut.
  page.addEventListener("pageshow", (event) => event.persisted && close());
  return {
    ready: () => said?.open === true,
    shown: () => over.shown(),
    set(next) {
      said = next;
      draw();
      if (!over.shown()) return;
      if (!said?.open) return close();
      // A row that held the focus may be gone with the list it was in: the sheet keeps the focus.
      if (!document.activeElement || document.activeElement === document.body) sheet.focus({ preventScroll: true });
    },
    show(opener) {
      if (over.shown() || !said?.open) return;
      refuse("");
      // The first row names the persona picked now.
      if (fresh) starts.replaceChildren(freshRow());
      // With a mouse the keyboard is at hand, and the field is where typing starts.
      over.show(opener, matchMedia("(hover: hover) and (pointer: fine)").matches ? field : sheet);
    },
    close,
  };
}
