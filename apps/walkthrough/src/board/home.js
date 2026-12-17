/**
 * The Code altitude: the files, and a file's lines. Down the side of a wide
 * board stand the files, with a box to find one: the person's own, then the
 * files of the part in focus, each with its job, then all of them as a tree
 * whose folders open and close. Beside them is the welcome, which says what
 * code is on the board and gives questions to ask, until a file is shown in
 * its place. On a narrow board the level is one pane: the welcome and then
 * the files in one scroller, or the file, with the files a press away. On a
 * board in between, a stop's lit lines have the files' room while a call is
 * on, until the person puts the files back beside them.
 *
 * The level keeps no place of its own. Which file shows, which lines are
 * lit and which wear the pick's mark are read from the view it is given, so
 * the same level serves the Project tab and every walkthrough's; a press on
 * a file's row asks to go there, and the level draws it when it is told to.
 *
 * Every file has its row, whether its folder is open or not, and a row is
 * kept once made: showing a file changes only which row is marked, so the
 * list keeps its place and a focused row its focus.
 *
 * The files of the part in focus hang under the part's own card, the seat:
 * the block the file came out of, as the map draws it, at the head of its
 * files beside the code. It wears the mark the map gives that part, and a
 * press on it goes up to the map, into that part.
 *
 * While a pull request is open, its changed files stand at the head of the
 * list, grouped as its card groups them, the files outside the project's
 * folder last; a press on one shows its change in the main pane (`pr/change.js`)
 * in the Project tab, until another file, or Close, takes its place. That one
 * row is the level's own to keep.
 *
 * When the file on screen changes while the level stays in front, its
 * lines come in where they stand, and a frame runs out of the file's row
 * onto them (`thread.js`): the person's own for a file they pressed, hers
 * for her stop in another file of the same part. Her stop in a file of
 * another part is the place's to carry, by way of the map.
 */
import { createCodeView } from "../code.js";
import { droppedPath } from "../dropped.js";
import { calm, pace } from "../motion.js";
import { count, fileCount, fileName } from "../names.js";
import { drawnBy, holdPlace } from "../pagescale.js";
import { createChangeView, foldsOf, listOf, nameOf } from "../pr/change.js";
import { textKey } from "../pr/stops.js";
import { KINDS, PR } from "../pr/words.js";
import { ATTACHED_THERE } from "../sentences.js";
import { aboutOf, noFileLine, noticeOf } from "./atlas.js";
import { within, zoomRect } from "./thread.js";

/** The questions the welcome suggests. */
export const QUESTIONS = [
  "What are the main parts, and how do they fit together?",
  "What happens when this starts up?",
  "Which file should I read first, and why?",
  "What's the trickiest part, and why is it written that way?",
];
/** The folder a file the person attached is filed under, with its slash (`../dropped.js` names the path). */
const YOURS = `${droppedPath("").split("/")[0]}/`;
/** With more files than this, a project's folders start closed. */
const OPEN_UP_TO = 80;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
const folderOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const byName = (a, b) => a.name.localeCompare(b.name);

/**
 * @typedef {{name: string, path: string, folders: Folder[], files: {name: string, path: string}[], count: number}} Folder
 *   a folder of the tree: `count` is how many files are in it, at any depth
 */

/**
 * The files as a tree: each folder's own folders first, then its files, by name.
 *
 * @param {{path: string}[]} files
 * @returns {Folder} the root, which has no name
 */
export function treeOf(files) {
  const root = { name: "", path: "", folders: [], files: [], count: 0 };
  const known = new Map([["", root]]);
  for (const { path } of files) {
    const parts = path.split("/");
    let folder = root;
    folder.count += 1;
    for (let depth = 1; depth < parts.length; depth += 1) {
      const within = parts.slice(0, depth).join("/");
      let next = known.get(within);
      if (!next) {
        next = { name: parts[depth - 1], path: within, folders: [], files: [], count: 0 };
        known.set(within, next);
        folder.folders.push(next);
      }
      next.count += 1;
      folder = next;
    }
    folder.files.push({ name: parts[parts.length - 1], path });
  }
  for (const folder of known.values()) {
    folder.folders.sort(byName);
    folder.files.sort(byName);
  }
  return root;
}

/**
 * What the welcome says is on the board.
 *
 * @param {{name: string, own?: boolean, more?: number, atLeast?: boolean}} project the code's name, whether it
 *   is this page's own source, and how many files it has past the ones listed
 * @param {number} files how many files are listed
 * @returns {{lead: string, name: string, tail: string}} one sentence in three parts; `name` is set apart
 */
export function boardLine(project, files) {
  const many = fileCount({ files, more: project.more, atLeast: project.atLeast });
  if (project.own) return { lead: `On the board: this page's own source code, ${many}.`, name: "", tail: "" };
  return { lead: "On the board: ", name: project.name, tail: `, ${many}.` };
}

/**
 * Whether a stop's lines are lit in a call: a call is on, and the file the Code shows holds lines of the stop
 * its walkthrough is at. That is when a board short of width for the list of files and those lines gives the
 * file the list's room.
 *
 * @param {Pick<import("./place.js").View, "live"|"code">} view
 * @returns {boolean}
 */
export const litInCall = (view) => view.live && view.code.lit !== null;

/**
 * The mark the part's card wears at the head of its files: the one the Map gives that part for the same
 * view, in the Map's own order. Picked by the person (`pick`) comes before the stop in play (`play`), which
 * comes before where the person stands (`place`).
 *
 * @param {Pick<import("./place.js").View, "walk"|"taken"|"spot"|"pick"|"trace">} view
 * @param {string|null} part the part's id
 * @returns {"pick"|"play"|"place"|""} empty for a part the Map would not mark
 */
export function seatMark(view, part) {
  if (!part) return "";
  if (view.pick?.kind === "part" && view.pick.id === part) return "pick";
  if (view.trace?.parts?.get(part)?.state === "current") return "play";
  const stands = !view.walk || view.taken ? (view.spot?.part ?? null) : null;
  return stands === part ? "place" : "";
}

/**
 * The links of a part as its rows read them: the ones that leave it, then the ones that reach it, in the
 * words its card under the map has for them, each with the place in the code that shows it, when one place
 * does.
 *
 * @param {import("../brain/map.js").ProjectMap} map
 * @param {string} id the part's id
 * @returns {{words: string, at: {path: string, line: number}|null}[]}
 */
export function linkRows(map, id) {
  const ways = aboutOf({ view: { map, pick: { kind: "part", id }, standing: {} } })?.ways ?? [];
  return ways.map(({ link, out, words }) => ({ words: `${out ? "→" : "←"} ${words}`, at: link.at }));
}

/**
 * @param {object} options
 * @param {object} options.source the code
 * @param {() => Promise<{name: string, own?: boolean, files: {path: string, bytes: number}[], more?: number, atLeast?: boolean}>} options.source.list
 *   the code's name and its files; `more` is how many files it has past the ones listed, and `atLeast` says
 *   it has more than those, too
 *   the code's name, whether it is this page's own source, and its files; the person's own are under `dropped/`
 * @param {(path: string) => Promise<string|null>} options.source.read
 * @param {((text: string) => unknown)|null} options.onAsk the person picked a question to ask; answers `true`
 *   when it was taken. `null` where nothing is asked from this board (a phone's or a tablet's, while the call
 *   is on another screen): the questions are things to say aloud, and none is pressed
 * @param {(target: import("./place.js").Target) => void} options.onGo the person pressed a file's row, or a
 *   row that leads to a place in a file
 * @param {() => void} [options.onClose] the person closed the open file
 * @param {(pick: {path: string, start: number, end: number}|null) => void} [options.onPick] the person picked
 *   lines in the file on screen, or let the picked ones go
 * @param {(() => void)|null} [options.onAskLines] the person wants to ask about the picked lines
 * @param {(on: boolean) => void} [options.onFiles] on a narrow board the person put the files in the file's
 *   place, or the file back
 * @param {((redraw: boolean) => void)|null} [options.onDraw] the person asked for the map to be drawn; `null`
 *   where no drawing is asked for from this board: the notice of a map not yet drawn keeps its sentence, and
 *   has no button
 * @param {boolean} [options.apart] the board stands apart from the call, on a phone or a tablet: a file the
 *   person attached is on the call's screen alone, and a stop in one says so in the file's place
 * @param {() => void} [options.onUp] the person pressed the seat: up to the map
 * @returns {import("./place.js").Level & {refresh: () => Promise<string|null>,
 *   setLive: (live: boolean, joining?: boolean) => void,
 *   project: () => {name: string, files: number, more: number, atLeast: boolean},
 *   paths: () => string[], top: number, body: HTMLElement}}
 *   the Code level: `show` draws what a view's `code` says (the file, its lit lines, the lines that wear the
 *   pick's mark, the part whose files stand first); `path` is the file whose lines are on screen, `null`
 *   while one is on its way, did not load or is gone; `top` is how far its code is scrolled, in lines, as
 *   the code view counts them. Beyond a level's own: `refresh` reads the list of files again and answers the
 *   path of a file of the person's that is new in it, or `null`; `setLive` says whether a call is on, which
 *   is when a suggested question can be asked, and whether one is on its way; `project` is the code's name
 *   and how many files it has, and `paths` the path of each of them
 */
export function createHome({ source, onAsk, onGo, onClose = () => {}, onPick = () => {}, onAskLines = null, onFiles = () => {}, onDraw = () => {}, apart = false, onUp = () => {}, pulls = null }) {
  /** The view that was last drawn. */
  let seen = null;
  /** The frame that travels for the file that last came on screen, as the way to take it away; `null` with none. */
  let framed = null;
  /** The row the person last pressed for a file, until that file is shown: its frame leaves from there. */
  let pressed = null;
  /**
   * What the code view was last asked to show, so the same view asks for nothing twice: the file and the tab
   * it was shown for (`place`), the lines lit in it, and the copy of its text.
   */
  let asked = { place: "", lit: "", text: undefined, target: null };
  /** Who is told what the cue to the lit lines says, and that a file's lines are on screen. */
  let tellCue = () => {};
  let tellDrawn = () => {};

  const code = createCodeView({
    read,
    model: () => seen?.model ?? "",
    advice: {
      failed: () => (seen?.driver ? `${seen.persona} is explaining it without the lines.` : ""),
      gone: () => (seen?.walk ? "Ask again for a fresh walkthrough." : "Pick another from the list."),
    },
    elsewhere: (path) => (apart && path.startsWith(YOURS) ? ATTACHED_THERE : ""),
    // Lines picked at a side of the open pull request keep that side, whatever comes in front later.
    onPick: (pick) => onPick(pick && atSide ? { ...pick, at: atSide.side } : pick),
    onAsk: onAskLines,
    onCue: (cue) => tellCue(cue),
  });

  // The code view's tools are of a file's lines: they stand in the row as one group, which shows while a
  // file is on screen and goes with it, whatever file the view last held.
  const fileTools = make("div", "file-tools");
  fileTools.append(...code.tools);
  fileTools.hidden = true;

  // The button that closes the open file, on the Project tab, and the way to the files where a narrow board
  // shows the file alone.
  const shut = button("btn text small file-close", "Close", () => {
    // Close leads from a change back to the welcome too.
    if (changing) {
      changing = null;
      return seen && show(seen);
    }
    onClose();
  });
  const filesTool = button("btn text small files-tool", "Files", () => listFiles(node.dataset.files !== "true", true));
  filesTool.setAttribute("aria-pressed", "false");
  // The way to the files where a stop's lit lines have their room (`data-list`): it puts the list back beside
  // the file, and folds it again. That is how the pane is seen and goes nowhere, so nobody is told of the press.
  const listTool = button("btn text small list-tool", "Files", () => {
    beside = !beside;
    drawList();
  });
  listTool.setAttribute("aria-pressed", "false");
  listTool.hidden = true;

  // `data-pane` says what the main pane holds: `home`, the welcome; `file`, a file; `part`, a part that has
  // no file. `data-files` says the files stand in the main pane's place, on a board that shows one of the two.
  // `data-list` says where the files stand on a board that shows both: `beside` the main pane, or `folded`,
  // which a board short of width for a stop's lit lines draws as the file alone.
  const node = make("div", "split");
  node.dataset.pane = "home";
  node.dataset.files = "false";
  node.dataset.list = "beside";

  let files = [];
  let listed = false;
  /** What the list last said the code is: its name, and whether it is this page's own source. */
  let codebase = { name: "" };
  /** The path of the file the view asks for, or `null`. */
  let opened = null;
  let live = false;
  /** Whether a call is being started: Start has been pressed, and the persona is not here yet. */
  let starting = false;
  /** Whether the person put the list of files back beside a stop's lit lines, in the call that is on. */
  let beside = false;
  /** The folders that are open, by path. */
  const unfolded = new Set();

  // ───────────── the welcome ─────────────

  // The map that has yet to be drawn is said over the welcome, with the way to have it drawn now. Its words
  // and the button's are the Map's own, written as the banner is shown.
  const drawNow = button("btn text small", "", () => onDraw?.(false));
  const mapWords = make("p");
  const mapBanner = make("div", "banner welcome-map");
  const mapMark = make("span", "banner-mark", "●");
  mapMark.setAttribute("aria-hidden", "true");
  mapBanner.append(mapMark, mapWords, drawNow);
  mapBanner.hidden = true;

  const about = make("p", "welcome-code");
  const triesLabel = make("p", "label tries-label");
  triesLabel.id = "tries-label";
  const tries = make("ul", "tries group");
  tries.setAttribute("aria-labelledby", triesLabel.id);
  // What a press on a question answers with, before a call: said where it was pressed.
  const answer = make("div", "tries-answer");
  answer.setAttribute("role", "status");

  function ask(question) {
    if (!onAsk) return;
    const taken = onAsk(question) === true;
    if (live || taken) return;
    const banner = make("div", "banner");
    const mark = make("span", "banner-mark", "●");
    mark.setAttribute("aria-hidden", "true");
    banner.append(mark, make("p", "", starting ? "The call is starting. Pick a question once it's on, or just ask." : "Press Start first. Then pick a question, or just ask."));
    answer.replaceChildren(banner);
  }
  for (const question of QUESTIONS) {
    const cell = button("cell", question, () => ask(question));
    // The mark that says a question can be pressed; the stylesheet draws it.
    const go = make("span", "cell-go");
    go.setAttribute("aria-hidden", "true");
    cell.append(go);
    const item = make("li");
    item.append(cell);
    tries.append(item);
  }

  /**
   * Before a call the questions are examples of what to ask; in one, each asks itself when pressed. `joining`
   * says a call is on its way, so a press is not answered with "Press Start".
   */
  function setLive(on, joining = false) {
    // Each call starts with the list folded under lit lines, whatever the person did with it in the last one.
    if (on && !live) beside = false;
    live = on;
    starting = joining;
    triesLabel.textContent = live ? (onAsk ? "Try asking" : "Try asking, out loud") : "Once you're talking, try";
    // A question can be pressed in a call, where pressing one asks it.
    const pressed = live && Boolean(onAsk);
    for (const cell of tries.querySelectorAll(".cell")) {
      cell.setAttribute("aria-disabled", String(!pressed));
      cell.lastElementChild.hidden = !pressed;
    }
    // What a press was answered with was true of the state the call has now left.
    answer.replaceChildren();
  }
  setLive(false);

  const welcome = make("div", "welcome");
  welcome.append(
    mapBanner,
    about,
    triesLabel,
    tries,
    answer,
    make("p", "fine", onAsk ? "You can also open a file, select some lines and ask about them, or attach a file of your own." : "You can also open a file and tap a line’s number to point at it, then ask about it out loud."),
  );

  // ───────────── a part that has no file ─────────────

  const partWords = make("p", "part-none-words");
  const partLinks = make("ul", "part-none-links");
  const partNone = make("div", "part-none");
  partNone.append(partWords, partLinks);
  partNone.hidden = true;
  code.node.hidden = true;

  // ───────────── an open pull request's change ─────────────

  /** The change of the pull request open on the board (its card and the rows of its index read so far), and the row whose change the main pane shows. */
  let change = null;
  let changing = null;
  /** The side of the open pull request the file on screen is read at, for a stop on one; `null` for the checkout. */
  let atSide = null;
  const changeView = createChangeView({ read: (side, path) => pulls?.read(side, path) ?? Promise.resolve(null) });
  changeView.node.hidden = true;
  const changedTitle = make("p", "label files-label pr-files-title");
  const changed = make("div", "pr-files");
  changed.hidden = true;
  /** The groups of a large pull request's list the person opened, by id. */
  const unfoldedGroups = new Set();

  /** Whether a walkthrough's tab is in front: its pane is never the change view, so the list is not offered there. */
  let walkInFront = false;

  /** The changed files, by the card's groups: each row with its kind, or why it was not read. */
  function drawChanged() {
    changed.hidden = change === null || walkInFront;
    label();
    if (!change) return changed.replaceChildren();
    changedTitle.textContent = PR.heading(change.card.number);
    const blocks = listOf(change.card.groups, change.rows).map((group) => {
      const list = make("ul", "files");
      list.append(
        ...group.rows.map((row) => {
          const words = nameOf(row);
          const said = row.note ? PR.notRead(row.note) : KINDS[row.kind];
          const entry = button("file row mono pr-row", "", () => void pick(row));
          entry.title = words.name;
          entry.setAttribute("aria-label", `${words.name}, ${said}`);
          entry.dataset.change = row.path;
          entry.setAttribute("aria-current", String(changing?.row.path === row.path));
          // The file's own name stands whole; the folders before it give way first, as the filter's rows do.
          const folder = words.name.includes("/") ? words.name.slice(0, words.name.lastIndexOf("/")) : "";
          entry.append(make("bdi", "file-name", fileName(words.name)));
          if (folder) entry.append(make("bdi", "file-in", folder));
          entry.append(make("span", `pr-row-kind${row.note ? " pr-row-note" : ""}`, said));
          const item = make("li", "file-item");
          item.append(entry);
          return item;
        }),
      );
      // A large one stands folded to its groups, each with its count, and opens a group at a time.
      if (foldsOf(change.card)) {
        const block = make("details", "pr-files-group");
        const over = make("summary", "folder row pr-group");
        const mark = make("span", "folder-mark", "▸");
        mark.setAttribute("aria-hidden", "true");
        over.append(mark, make("bdi", "folder-name", group.name), make("span", "folder-count count", group.rows.length.toLocaleString("en-US")));
        block.append(over, list);
        block.open = unfoldedGroups.has(group.id);
        block.addEventListener("toggle", () => {
          if (block.open) unfoldedGroups.add(group.id);
          else unfoldedGroups.delete(group.id);
          mark.textContent = block.open ? "▾" : "▸";
        });
        mark.textContent = block.open ? "▾" : "▸";
        return block;
      }
      const over = make("p", "label files-label pr-group", group.name);
      if (group.outside) over.dataset.outside = "true";
      const block = make("div", "pr-files-group");
      block.append(over, list);
      return block;
    });
    changed.replaceChildren(changedTitle, ...blocks);
  }

  /** A changed file's row was pressed: its change comes into the main pane once its hunks are read. */
  async function pick(row) {
    listFiles(false);
    const mine = { row, file: null };
    changing = mine;
    drawChanged();
    // The list is drawn again: the pressed row's new button keeps the keyboard's focus.
    [...changed.querySelectorAll(".pr-row")].find((one) => one.dataset.change === row.path)?.focus();
    if (seen) show(seen);
    const file = await (pulls?.file(row.path) ?? Promise.resolve(null));
    if (changing !== mine) return;
    mine.file = file ?? { path: row.path, kind: row.kind, hunks: [], failed: true };
    if (seen) show(seen);
  }

  const main = make("div", "split-main");
  main.append(welcome, partNone, code.node, changeView.node);

  // ───────────── the files ─────────────

  const filter = make("input", "files-filter field small");
  filter.type = "search";
  filter.placeholder = "Find a file";
  filter.setAttribute("aria-label", "Find a file");
  // It takes file names: nothing in it is a sentence to correct.
  filter.setAttribute("autocapitalize", "none");
  filter.setAttribute("autocorrect", "off");
  filter.spellcheck = false;
  filter.hidden = true;
  /** Where the list says that it is loading, or that it did not load. */
  const state = make("div", "files-state");
  const yoursLabel = make("p", "label files-label", "Your files");
  const yours = make("ul", "files");
  // The seat: the card of the part in focus, as the map draws a part, with the part's files hanging under it.
  const seatName = make("span", "seat-name");
  const seatNote = make("span", "seat-note");
  const seat = button("seat", "", () => onUp());
  seat.append(seatName, seatNote);
  const ofPart = make("ul", "files files-part");
  const allLabel = make("p", "label files-label", "All files");
  const all = make("ul", "files");
  const groups = make("div", "files-groups");
  groups.append(yoursLabel, yours, seat, ofPart, allLabel, all);
  groups.hidden = true;
  const found = make("ul", "files");
  found.hidden = true;
  const none = make("p", "files-none fine");
  none.hidden = true;
  // What the filter found, for assistive technology: the list itself changes without a word.
  const told = make("p", "visually-hidden");
  told.setAttribute("role", "status");
  const side = make("div", "split-list");
  side.append(make("p", "label files-title", "Files"), filter, state, changed, groups, found, none, told);
  // The list scrolls under the box that finds a file, which may hold the caret.
  holdPlace(side);

  // The welcome comes before the files in the page, as a narrow board shows them; a wide board places the files first.
  node.append(main, side);

  const isYours = (file) => file.path.startsWith(YOURS);

  /** Put the files in the main pane's place on a narrow board, or the main pane back. `pressed` says the person asked. */
  function listFiles(on, pressed = false) {
    if ((node.dataset.files === "true") === on) return;
    node.dataset.files = String(on);
    filesTool.setAttribute("aria-pressed", String(on));
    if (pressed) onFiles(on);
  }

  /**
   * Say where the list stands on a board that shows both (`data-list`), and show the tool that moves it. While
   * a stop's lines are lit in a call the list is folded, until the person puts it back, and the tool is in the
   * row; at any other time the list is beside the main pane, and there is no tool.
   */
  function drawList() {
    const lit = seen !== null && litInCall(seen);
    listTool.hidden = !lit;
    listTool.setAttribute("aria-pressed", String(lit && beside));
    node.dataset.list = lit && !beside ? "folded" : "beside";
    keepFocus();
  }

  /**
   * A list that is no longer drawn, folded with the keyboard in it, hands the focus to the tool that puts it
   * back. `held` says the keyboard was in the list.
   */
  function keepFocus(held = side.contains(document.activeElement)) {
    if (held && node.dataset.list === "folded" && getComputedStyle(side).visibility === "hidden") listTool.focus({ preventScroll: true });
  }
  // The board's width alone may fold the list, and a browser may take the focus from what is no longer drawn
  // before anything hears of the width: the list hands the focus on as it loses it to nothing.
  side.addEventListener("focusout", (event) => {
    if (event.relatedTarget === null) keepFocus(true);
  });

  /**
   * A file's row. `caption` says where the file is, for a row that stands outside its folder; `job` is what
   * the file does in its part, for a row among the part's files.
   */
  function fileRow(file, depth, caption, job) {
    const entry = button("file row mono", "", () => {
      // The row was the way back from the files, where they stood in the file's place.
      listFiles(false);
      // A file of the checkout takes the place of a change.
      changing = null;
      drawChanged();
      pressed = entry;
      onGo({ file: file.path });
    });
    entry.title = file.path;
    entry.style.setProperty("--depth", String(depth));
    entry.setAttribute("aria-current", String(file.path === opened));
    // A name is set apart from what stands beside it, whichever way its letters run.
    entry.append(make("bdi", "file-name", fileName(file.path)));
    if (caption) entry.append(make("bdi", "file-in", caption));
    if (job) {
      entry.classList.add("has-job");
      entry.append(make("span", "file-job", job));
    }
    const item = make("li", "file-item");
    item.append(entry);
    return item;
  }

  /** A folder's row, and under it its folders and files: all of them are made, and a closed folder's are not drawn. */
  function folderRow(folder, depth) {
    const entry = button("folder row mono", "", () => {
      if (unfolded.has(folder.path)) unfolded.delete(folder.path);
      else unfolded.add(folder.path);
      fold();
    });
    entry.dataset.folder = folder.path;
    entry.style.setProperty("--depth", String(depth));
    const mark = make("span", "folder-mark");
    mark.setAttribute("aria-hidden", "true");
    entry.append(mark, make("bdi", "folder-name", folder.name), make("span", "folder-count count", folder.count.toLocaleString("en-US")));
    const inside = make("ul", "files");
    inside.setAttribute("role", "group");
    inside.append(...folder.folders.map((one) => folderRow(one, depth + 1)), ...folder.files.map((file) => fileRow(file, depth + 1)));
    const item = make("li");
    item.append(entry, inside);
    function fold() {
      const unfoldedNow = unfolded.has(folder.path);
      entry.setAttribute("aria-expanded", String(unfoldedNow));
      mark.textContent = unfoldedNow ? "▾" : "▸";
      inside.hidden = !unfoldedNow;
    }
    fold();
    return item;
  }

  /** A row of the list that is drawn: one inside a closed folder, or in the list the filter has replaced, is not. */
  const drawn = (entry) => !entry.closest("[hidden]");

  /** Mark the rows of the file on screen. */
  function markOpen() {
    for (const entry of side.querySelectorAll(".file")) entry.setAttribute("aria-current", String(entry.title === opened));
  }

  /**
   * The list's place, to give back once rows have come or gone over it: the first row in sight, and where it
   * stands. Not every browser keeps what a scroller shows where it is when its content grows over it. A list
   * at its top has no place to keep: what comes there is to be seen.
   *
   * @returns {() => void} puts the row back where it stood, by moving the list alone
   */
  function standing() {
    if (side.scrollTop <= 0) return () => {};
    const edge = side.getBoundingClientRect().top;
    const row = [...side.querySelectorAll(".row")].find((one) => drawn(one) && one.getBoundingClientRect().bottom > edge);
    if (!row) return () => {};
    const stood = row.getBoundingClientRect().top;
    // The rects are in the window's px, and the list scrolls in the page's own.
    return () => {
      if (row.isConnected && drawn(row)) side.scrollTop += (row.getBoundingClientRect().top - stood) / drawnBy(side);
    };
  }

  /** The part whose files stand first in the list, as last drawn: the map it came from, and its id. */
  let focus = { map: null, part: null };
  /**
   * The files of the part in focus, each with its job, under the part's card, which says its name and how
   * many they are. They stand over the tree, which keeps its place under them: a row pressed there stays
   * under the pointer.
   */
  function drawPart(map, id) {
    if (focus.map === map && focus.part === id) return;
    focus = { map, part: id };
    const part = id ? map?.parts.find((one) => one.id === id) : null;
    const held = part?.files ?? [];
    const back = standing();
    // A card that goes while the keyboard is on it hands the focus to the box that finds a file.
    if (!part && document.activeElement === seat) filter.focus({ preventScroll: true });
    put(seatName, part?.name ?? "");
    put(seatNote, part ? count(held.length, "file") : "");
    if (part) seat.setAttribute("aria-label", `${part.name}, ${count(held.length, "file")}. On the map: go up to the map.`);
    ofPart.replaceChildren(...held.map((file) => fileRow(file, 0, "", file.role)));
    label();
    markOpen();
    back();
  }

  /** The seat wears the mark the Map gives its part for the view, and its files' stem the same ink. */
  function drawSeat(view) {
    const mark = seatMark(view, view.code.part);
    for (const one of [seat, ofPart]) {
      if (mark) one.dataset.mark = mark;
      else delete one.dataset.mark;
    }
  }

  /**
   * The labels over each run of files: the tree is named only when something stands over it. Under a pull request's
   * files it is named by the project, as each of the change's groups is by its own name.
   */
  function label() {
    const mine = yours.childElementCount > 0;
    const part = ofPart.childElementCount > 0;
    const pulled = change !== null && !changed.hidden;
    yoursLabel.hidden = yours.hidden = !mine;
    seat.hidden = ofPart.hidden = !part;
    allLabel.textContent = pulled ? change.card.project : "All files";
    allLabel.hidden = !pulled && !mine && !part;
  }

  /** Draw the lists from the files: the person's, then the project's tree. A focused row keeps the focus. */
  function drawLists() {
    const focused = side.contains(document.activeElement) ? document.activeElement : null;
    yours.replaceChildren(...files.filter(isYours).map((file) => fileRow(file, 0)));
    const tree = treeOf(files.filter((file) => !isYours(file)));
    all.replaceChildren(...tree.folders.map((folder) => folderRow(folder, 0)), ...tree.files.map((file) => fileRow(file, 0)));
    label();
    find();
    if (!focused || focused.isConnected) return;
    const same = (entry) => (focused.title ? entry.title === focused.title : focused.dataset.folder !== undefined && entry.dataset.folder === focused.dataset.folder);
    // A row that is no longer in the list hands the focus to the box that finds a file.
    const next = [...side.querySelectorAll("button")].find((entry) => same(entry) && drawn(entry)) ?? filter;
    next.focus({ preventScroll: true });
  }

  /** Show the files the filter finds, each with where it is, in place of the tree; with no filter, the tree. */
  function find() {
    const wanted = filter.value.trim().toLowerCase();
    const matches = wanted ? files.filter((file) => file.path.toLowerCase().includes(wanted)) : [];
    groups.hidden = wanted !== "";
    found.hidden = matches.length === 0;
    found.replaceChildren(...matches.map((file) => fileRow(file, 0, isYours(file) ? "Your files" : folderOf(file.path))));
    const nothing = wanted !== "" && matches.length === 0;
    none.hidden = !nothing;
    none.textContent = nothing ? `No file matches “${filter.value.trim()}”.` : "";
    told.textContent = wanted === "" ? "" : nothing ? none.textContent : `${matches.length} ${matches.length === 1 ? "file matches" : "files match"}.`;
    markOpen();
  }
  filter.addEventListener("input", find);

  /** Open the folders a file is in, so its row is in the list. */
  function unfold(path) {
    const parts = path.split("/");
    let changed = false;
    for (let depth = 1; depth < parts.length; depth += 1) {
      const folder = parts.slice(0, depth).join("/");
      if (!unfolded.has(folder)) changed = true;
      unfolded.add(folder);
    }
    if (changed) drawLists();
  }

  /**
   * Bring the row of the file on screen inside the list, by moving the list alone. A row that is out of sight
   * goes to the middle: its neighbours show, and the board can lose some height without hiding it. One that an
   * edge cuts, or that stands hard against one, is where the person pressed it, and moves only as far as the
   * list's own margin. A file of the part in focus has two rows, among the part's files and in the tree: the
   * one that is in sight is the one to keep there, whole before cut, and with neither in sight the first.
   *
   * While the board follows her (`hers`) nobody pressed a row, and her stop's file is shown where it hangs
   * under its part's card, with the card: the block the file came out of stands beside it at rest, wherever
   * a stop before left the list. The card comes first where the list is too short for both.
   *
   * @param {boolean} [hers] whether the board follows the walkthrough laid on
   */
  function bringRow(hers = false) {
    const rows = [...side.querySelectorAll('.file[aria-current="true"]')].filter(drawn);
    if (rows.length === 0) return;
    // The rects are in the window's px; the list scrolls, and its margin is written, in the page's own.
    const by = drawnBy(side);
    const list = side.getBoundingClientRect();
    const room = (parseFloat(getComputedStyle(side).scrollPaddingTop) || 0) * by;
    if (hers && !seat.hidden && ofPart.contains(rows[0])) {
      const [head, row] = [seat.getBoundingClientRect(), rows[0].getBoundingClientRect()];
      if (head.top < list.top + room) side.scrollTop -= (list.top + room - head.top) / by;
      else if (row.bottom > list.bottom - room) side.scrollTop += Math.min(row.bottom - (list.bottom - room), head.top - (list.top + room)) / by;
      return;
    }
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const box = boxes.find((one) => one.top >= list.top + room && one.bottom <= list.bottom - room) ?? boxes.find((one) => one.bottom > list.top && one.top < list.bottom) ?? boxes[0];
    if (box.bottom <= list.top || box.top >= list.bottom) side.scrollTop += (box.top - list.top - (list.height - box.height) / 2) / by;
    else if (box.top < list.top + room) side.scrollTop -= (list.top + room - box.top) / by;
    else if (box.bottom > list.bottom - room) side.scrollTop += (box.bottom - (list.bottom - room)) / by;
  }

  function describe() {
    const line = boardLine(codebase, files.filter((file) => !isYours(file)).length);
    about.replaceChildren(line.lead, ...(line.name ? [make("strong", "", line.name), line.tail] : []));
  }

  /**
   * A file's text, for the code view. A file of the list that turns out to be gone leaves the list at once: the
   * list does not go on offering it, marked as the file on screen, until the next time the list is read.
   */
  async function read(path) {
    if (atSide) return pulls ? pulls.read(atSide.side, path, atSide.head) : null;
    const text = await source.read(path);
    if (text === null && files.some((file) => file.path === path)) {
      // The row that goes may hold the focus: the row after it takes it, so the keyboard keeps its place.
      const rows = [...side.querySelectorAll("button")].filter(drawn);
      const at = rows.indexOf(document.activeElement);
      if (at !== -1 && rows[at].title === path) (rows[at + 1] ?? rows[at - 1])?.focus({ preventScroll: true });
      files = files.filter((file) => file.path !== path);
      describe();
      drawLists();
    }
    return text;
  }

  async function refresh() {
    // The button that asks for the list again goes with its notice: the focus it holds is passed on, to the next
    // such button or to the box that finds a file.
    const pressed = state.contains(document.activeElement);
    if (!listed) state.replaceChildren(make("p", "fine", "Loading the files…"));
    let listing;
    try {
      listing = await source.list();
    } catch {
      const banner = make("div", "banner caution");
      banner.setAttribute("role", "alert");
      const mark = make("span", "banner-mark", "✕");
      mark.setAttribute("aria-hidden", "true");
      const again = button("btn text small", "Try again", () => void refresh());
      banner.append(mark, make("p", "", "The file list didn't load."), again);
      state.replaceChildren(banner);
      if (pressed) again.focus({ preventScroll: true });
      return null;
    }
    const before = new Set(files.map((file) => file.path));
    // A small project shows all of its files; a large one starts with its folders closed.
    if (!listed && listing.files.length <= OPEN_UP_TO) {
      for (const { path } of listing.files) {
        for (let folder = folderOf(path); folder !== ""; folder = folderOf(folder)) unfolded.add(folder);
      }
    }
    const landed = listed ? (listing.files.filter((file) => isYours(file) && !before.has(file.path)).pop()?.path ?? null) : null;
    files = listing.files;
    codebase = { name: listing.name, own: listing.own, more: listing.more ?? 0, atLeast: listing.atLeast === true };
    listed = true;
    state.replaceChildren();
    filter.hidden = false;
    if (pressed) filter.focus({ preventScroll: true });
    describe();
    drawLists();
    // A file of the person's that a newer one of its name replaced is read again where it is on screen.
    if (landed === null && opened?.startsWith(YOURS) && asked.target) await code.show(asked.target).catch(() => {});
    return landed;
  }

  // ───────────── drawing a view ─────────────

  /**
   * The map that has yet to be drawn, said over the welcome in the Map's own words while a model is connected
   * to draw it. Only the missing map is said here: what became of a drawing is the Map's to say, and one
   * under way is on the board's edge, with the button that cancels it.
   */
  function drawBanner({ map, standing, model }) {
    const undrawn = Boolean(map) && !standing.drawn && !standing.making;
    // A press while a question is at work is kept until the questions are done (`pending`).
    const notice = undrawn ? noticeOf({ standing: { ...standing, failed: null }, model, kept: Boolean(standing.pending) }) : null;
    const held = document.activeElement === drawNow;
    mapBanner.hidden = !notice;
    if (notice) {
      put(mapWords, notice.text);
      drawNow.hidden = !onDraw;
      drawNow.disabled = notice.button.off;
      put(drawNow, notice.button.label);
    }
    // The button that was pressed is gone, or off: the keyboard goes on to the first question.
    if (held && (!notice || drawNow.disabled)) tries.querySelector(".cell")?.focus({ preventScroll: true });
  }

  /** A part that has no file, in the file's place: what it is, and its links, each leading to where the code shows it. */
  function drawNone(map, part) {
    put(partWords, noFileLine(part));
    partLinks.replaceChildren(
      ...linkRows(map, part.id).map(({ words, at }) => {
        const row = at ? button("row part-link", "", () => onGo({ file: at.path, lines: { start: at.line, end: at.line } })) : make("p", "row part-link");
        row.append(make("span", "part-link-words", words));
        if (at) row.append(make("span", "part-link-at mono", `${fileName(at.path)} · line ${at.line}`));
        const item = make("li");
        item.append(row);
        return item;
      }),
    );
  }

  /**
   * Draw what the view's `code` says: the file with its lit lines, where the person left it or on the lines
   * they went to; a part that has no file; or the welcome. The same view draws nothing twice.
   *
   * @param {import("./place.js").View} view
   */
  function show(view, { arriving = false } = {}) {
    const before = seen;
    seen = view;
    const { file, part, lit, see, marked, top } = view.code;
    const { map, walk, at } = view;
    const within = part ? (map?.parts.find((one) => one.id === part) ?? null) : null;
    // A change pressed in the list shows in the Project tab, over whatever the place has there.
    const pane = changing && !walk ? "change" : file ? "file" : within ? "part" : "home";
    if (walkInFront !== Boolean(walk)) {
      walkInFront = Boolean(walk);
      drawChanged();
    }

    drawBanner(view);
    drawPart(map, part);
    drawSeat(view);
    fileTools.hidden = pane !== "file";
    // Close leads back to the welcome, which a walkthrough's tab does not have.
    shut.hidden = Boolean(walk) || (pane !== "file" && pane !== "change");

    const changed = opened !== file;
    opened = file;
    node.dataset.pane = pane;
    welcome.hidden = pane !== "home";
    partNone.hidden = pane !== "part";
    code.node.hidden = pane !== "file";
    changeView.node.hidden = pane !== "change";
    // A file whose hunks are still read is named at once, and says so.
    if (pane === "change") changeView.show({ file: changing.file, row: changing.row, width: main.clientWidth || 0 });
    drawList();
    if (pane === "part") drawNone(map, within);
    if (changed) {
      // A file of the person's has no folder to open.
      if (file && !isYours({ path: file })) unfold(file);
      markOpen();
      bringRow(Boolean(walk) && !view.taken);
      // With no file's row to keep in sight, the list is read from its top.
      if (!file) side.scrollTop = 0;
    }

    if (file) {
      const stop = walk ? walk.stops[at] : null;
      // A stop on a side of a pull request reads that side at the commit its walk was made on, never the checkout.
      const onSide = stop?.side && stop.path === file ? stop : null;
      atSide = onSide ? { side: onSide.side, head: walk.pr?.head ?? null } : null;
      // A walkthrough keeps the text of each file it names, so its lit lines are the lines the model read.
      const text = walk?.texts?.get(onSide ? textKey(onSide) : file);
      const following = Boolean(walk) && !view.taken;
      // Each tab has its own place in a file: the project's, and each walkthrough's, on each side.
      const place = `${walk?.id ?? ""}|${onSide?.side ?? ""}|${file}`;
      const lines = lit ? `${lit.start}-${lit.end}` : "";
      if (place !== asked.place || lines !== asked.lit || text !== asked.text) {
        // Where the view goes. While the board follows, to the lit lines. Otherwise the place is the person's:
        // a file that comes on screen goes back to where they left it, or the first time to the lines they
        // went to; a file that only changes what is lit in it stays exactly where it is.
        const arrives = place !== asked.place;
        const where = following ? {} : arrives ? (top === undefined ? { see } : { top }) : { top: code.top };
        // A file that takes another's place while the level stays in front comes in where it stands.
        const fades = changed && !arriving && Boolean(before);
        const target = { path: file, ...(lit ?? {}), text, about: lit ? `stop ${at + 1} of ${walk.stops.length}, ${stop.label}` : "", ...where, fades };
        asked = { place, lit: lines, text, target };
        void code.show(target).then(() => tellDrawn(), () => tellDrawn());
      } else code.settle();
    } else asked = { place: "", lit: "", text: undefined, target: null };
    code.pick(file && marked ? { path: file, ...marked } : null);
    // The way walked, in the file: the lines of the stops already heard.
    const heard = walk && file ? walk.stops.flatMap((stop, index) => (stop.path === file && index !== at && view.heard?.has(index) ? [{ start: stop.start, end: stop.end }] : [])) : [];
    code.walked(file ?? null, heard);
    if (changed && !arriving && before && file) carry(before, view);
    pressed = null;
  }

  // ───────────── where a file came from ─────────────

  /** Whether a row of the list is drawn and in sight in it: a list that is folded away has its rows, and draws none. */
  const inSight = (row) => getComputedStyle(side).visibility !== "hidden" && row.isConnected && drawn(row) && within(side, { nodes: [row], clip: side })?.height > 1;

  /**
   * The row a file that has come on screen came out of: the one the person pressed for it, else the first
   * row of the file on screen, which for a file of the part in focus is the one under the seat. `null`
   * where no such row is drawn and in sight.
   */
  function rowOf(file) {
    if (pressed?.title === file && inSight(pressed)) return pressed;
    return [...side.querySelectorAll('.file[aria-current="true"]')].find(inSight) ?? null;
  }

  /**
   * Where what the main pane shows stands: the lit lines, or with none the picked ones, as much of them as is
   * in sight, where their own slide brings them to rest; else the file's pane; else the pane itself.
   */
  function anchor() {
    if (node.dataset.pane !== "file") return main;
    const lines = code.marked();
    return lines ? { nodes: [lines.first, lines.last], clip: code.body, rested: code.rested } : code.body;
  }

  /** Takes away what travelled for the file before. */
  function settle() {
    framed?.();
    framed = null;
  }

  /**
   * Say where the file that has come on screen came from, while the level stays in front: one frame runs
   * out of the file's row onto its lines, or onto its pane while they are on their way. It is the person's
   * teal for a file they opened, and her gold for her stop in another file of the same part. Nothing runs
   * for another tab's file, which came out of nothing; for her stop in a file of another part, which goes by
   * way of the map where there is one; or where no row of the file is drawn and in sight.
   */
  function carry(before, view) {
    settle();
    if (calm() || before.walk !== view.walk) return;
    const hers = Boolean(view.walk) && !view.taken;
    if (hers && before.code.part !== view.code.part) return;
    const row = rowOf(view.code.file);
    const [first, landing] = [row ? within(node, row) : null, within(node, anchor())];
    if (first && landing) framed = zoomRect(node, first, landing, { tone: hers ? "persona" : "person", ...pace(node, "--dur-step") });
  }

  // The list changes when the board's width puts the files beside the file again: the files no longer stand
  // in its place. A width that folds the list away may have come with the keyboard in it.
  new ResizeObserver(() => {
    if (node.clientWidth >= 600) listFiles(false);
    keepFocus();
    // The change view's layout follows the board's width: side by side, or Before above Now.
    if (!changeView.node.hidden && changing) changeView.show({ file: changing.file, row: changing.row, width: main.clientWidth || 0 });
  }).observe(node);

  return {
    node,
    tools: [fileTools, shut, filesTool, listTool],
    show,
    reveal() {
      const { see, top } = seen?.code ?? {};
      // While the board follows: the lit lines, or the lines that wear the pick's mark. Once the place is the
      // person's own it is where they left it, but for lines they have just gone to, which a file that is
      // still on its way goes to by itself.
      if (seen?.walk && !seen.taken) code.reveal();
      else if (see && top === undefined && code.path === asked.target?.path) void code.show({ ...asked.target, top: undefined, see });
      bringRow(Boolean(seen?.walk) && !seen.taken);
    },
    focusTarget: () => (node.dataset.pane === "file" ? code.body : node.dataset.pane === "part" ? (partLinks.querySelector("button") ?? filesTool) : tries.querySelector(".cell")),
    /** Where what the level shows of a move's subject stands: the lines it shows, else the file's pane. */
    anchor,
    /**
     * The level is being measured and moved as a whole: the frame that travels inside it is dropped. Its
     * lines' own slide goes on inside it, and `anchor` says where that ends; but for a level that has just
     * come into the pane (`fresh`), which nobody saw where it slid from: there the lines are where they stand.
     *
     * @param {{fresh?: boolean}} [how]
     */
    still({ fresh = false } = {}) {
      settle();
      if (fresh) code.still();
    },
    onCue(tell) {
      tellCue = tell;
    },
    follow: () => code.follow(),
    onDrawn(tell) {
      tellDrawn = tell;
    },
    /** The file whose lines are on screen, or `null`. */
    get path() {
      return node.dataset.pane === "file" ? code.path : null;
    },
    /** How far the code on screen is scrolled, in lines, as the code view counts them. */
    get top() {
      return code.top;
    },
    body: code.body,
    refresh,
    setLive,
    /**
     * The pull request open on the board changed: its changed files at the head of the list, `null` for none.
     *
     * @param {{card: object, rows: object[]}|null} next
     */
    setChange(next) {
      change = next;
      if (!change || (changing && !change.rows.some((row) => row.path === changing.row.path))) changing = null;
      drawChanged();
      if (seen) show(seen);
    },
    project: () => ({ name: codebase.name, files: files.filter((file) => !isYours(file)).length, more: codebase.more ?? 0, atLeast: codebase.atLeast === true }),
    paths: () => files.filter((file) => !isYours(file)).map((file) => file.path),
  };
}
