/**
 * The composer: the person's things at the bottom of the page. The box they
 * type a question in, the files they attach for the model (picked, pasted,
 * or dropped anywhere on the page) with what went wrong attaching one said
 * beside them, the one thing they pointed at on the board where the board
 * does not say so itself, the preview of their camera with a line that says
 * who sees it, and how hard they ask the model to think.
 */
import { carried, createCamera, createTray, folderLine } from "./attachments.js";
import { about } from "./names.js";
import { createSegmented } from "./segmented.js";

/** How long the sheet a file is dropped on stays up after the last sign of a drag, in milliseconds. */
const DRAG_QUIET_MS = 1_000;
/** The most problems with files shown at once. */
const PROBLEMS_MAX = 5;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * Whether what the person pointed at has a chip over the typed box. A part or a link of the map has none: the
 * card under the map says that it goes with the next question, with the way to let it go, and a row that came
 * and went here with each pick would move the map under the pointer. The typed box asks about it all the same.
 *
 * @param {import("./names.js").Named} pick
 * @returns {boolean}
 */
export const chipped = (pick) => pick.kind !== "part" && pick.kind !== "link";

/** A list as it is said: "a", "a and b", "a, b and c". */
const listed = (items) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * @param {object} options
 * @param {object} options.el the composer's elements
 * @param {HTMLFormElement} options.el.say the form the typed box is sent with
 * @param {HTMLTextAreaElement} options.el.words the typed box
 * @param {HTMLButtonElement} options.el.send
 * @param {HTMLButtonElement} options.el.attach opens the file picker
 * @param {HTMLInputElement} options.el.files the file picker
 * @param {HTMLElement} options.el.tray where the attached files are listed
 * @param {HTMLElement} options.el.problem says, beside the files, why one could not be attached
 * @param {HTMLVideoElement} options.el.self shows the person what their camera sees
 * @param {HTMLElement} [options.el.selfNote] says, beside that picture, who sees it; without it, or without
 *   `modelName`, the page's own words stay there
 * @param {HTMLElement} options.el.depth Depth: a radiogroup whose radios carry the effort in `data-value`
 * @param {HTMLInputElement} options.el.effort holds the Depth that is chosen
 * @param {HTMLElement} options.el.drop shown while a file is dragged over the page
 * @param {EventTarget} options.page where a file may be pasted or dropped: the whole window
 * @param {() => string} options.personaName who a typed question goes to
 * @param {() => string} [options.modelName] the model that does the thinking, as the page names it now, or `""`
 *   when none is connected: who gets the camera's picture
 * @param {(text: string) => boolean} options.onAsk the person sent what they typed; answers whether it was
 *   taken, and the box is emptied when it was
 * @param {(attachments: object[]) => void} options.onAdded files went on the tray, as the attachments they became
 * @param {() => void} [options.onDragIn] a file is being dragged over the page, and the sheet to drop it on is up
 * @returns {{tray: ReturnType<typeof createTray>, camera: ReturnType<typeof createCamera>, effort: () => string,
 *   setLive: (live: boolean) => void, named: () => void, problem: (text: string) => void,
 *   pick: (pick: import("./attachments.js").Pick|null) => void, dragging: () => void}} `tray` holds what is
 *   attached for the next request; `camera` is the person's camera, which the model looks through; `effort` is
 *   the Depth the person chose; `setLive` says whether a call is live, which is when a question can be typed;
 *   `named` says the persona's or the model's name changed, so the lines that carry them are written again;
 *   `problem` says, beside the files, that something went wrong with one; `pick` says what the person
 *   pointed at on the board (a part, a link, a stop or lines, as the page names it), or `null` when they let
 *   it go: the typed box asks about it, and a stop or lines have a chip over the box (`chipped`); `dragging`
 *   says a file is being dragged over a part of the page the window cannot hear (a frame), so the sheet to
 *   drop it on comes up
 */
export function createComposer({ el, page, personaName, modelName, onAsk, onAdded, onDragIn = () => {} }) {
  /** What the person pointed at on the board: the typed box asks about it. */
  let picked = null;

  // ───────────── what went wrong with a file ─────────────

  const forgive = () => el.problem.replaceChildren();

  /** One line for each problem, beside the files. It stays until it is dismissed, or a newer act makes it old news. */
  function problem(text) {
    if (!text || [...el.problem.children].some((line) => line.firstChild.textContent === text)) return;
    const line = make("span", "tray-problem-line");
    const dismiss = make("button", "tray-problem-dismiss", "✕");
    dismiss.type = "button";
    dismiss.setAttribute("aria-label", "Dismiss");
    dismiss.addEventListener("click", () => {
      // The button goes with its line: the next line's takes the focus it had, or the way to attach again.
      const focused = document.activeElement === dismiss;
      const next = line.nextElementSibling ?? line.previousElementSibling;
      line.remove();
      if (focused) (next?.lastChild ?? el.attach).focus();
    });
    line.append(make("span", "tray-problem-words", text), dismiss);
    el.problem.append(line);
    while (el.problem.childElementCount > PROBLEMS_MAX) el.problem.firstElementChild.remove();
  }

  // ───────────── the files and the camera ─────────────

  /** Says once, to assistive technology, what was attached: the chip that appears is only seen. */
  const told = make("span", "visually-hidden");
  told.setAttribute("role", "status");
  el.say.after(told);

  const tray = createTray({
    list: el.tray,
    fallback: el.attach,
    onAdded(attachments) {
      told.textContent = `${listed(attachments.map((attachment) => attachment.name))} attached.`;
      onAdded(attachments);
    },
    onProblem: problem,
    // The files went with a question: what was wrong with others is no longer news.
    onTaken: forgive,
  });
  const camera = createCamera(el.self, { onChange: (on) => on && note() });

  /** Put files on the tray. What was wrong with the last ones is no longer news. */
  function attach({ files, folders }) {
    if (files.length === 0 && folders.length === 0) return;
    forgive();
    for (const name of folders) problem(folderLine(name));
    if (files.length > 0) void tray.add(files);
  }

  el.attach.addEventListener("click", () => el.files.click());
  el.files.addEventListener("change", () => {
    attach({ files: [...el.files.files], folders: [] });
    el.files.value = "";
  });
  page.addEventListener("paste", (event) => attach(carried(event.clipboardData)));

  // ───────────── a file dragged over the page ─────────────

  const hasFiles = (event) => Boolean(event.dataTransfer?.types.includes("Files"));
  /** A drag that carries no file and is over the typed box is the box's own: picked code can be dropped into it. */
  const forWords = (event) => !hasFiles(event) && event.target === el.words;

  let entered = 0;
  let watch = 0;
  function lower() {
    entered = 0;
    clearTimeout(watch);
    el.drop.hidden = true;
  }
  /**
   * The sheet is up while a file is dragged over the page. A drag that ends where the page cannot hear it (in
   * another window, or over a frame) only stops moving, so the sheet also comes down when no move has been
   * heard for a while.
   */
  function lift() {
    if (el.drop.hidden) {
      el.drop.hidden = false;
      onDragIn();
    }
    clearTimeout(watch);
    watch = setTimeout(lower, DRAG_QUIET_MS);
  }
  page.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    entered += 1;
    lift();
  });
  page.addEventListener("dragleave", (event) => {
    if (!hasFiles(event)) return;
    entered = Math.max(0, entered - 1);
    if (entered === 0) lower();
  });
  // Every other drag over the page is cancelled, so a link or a file let go anywhere never replaces the page.
  page.addEventListener("dragover", (event) => {
    if (forWords(event)) return;
    event.preventDefault();
    if (hasFiles(event)) lift();
  });
  page.addEventListener("drop", (event) => {
    if (forWords(event)) return;
    event.preventDefault();
    lower();
    attach(carried(event.dataTransfer));
  });

  // ───────────── Depth ─────────────

  createSegmented({ group: el.depth, onPick: (radio) => (el.effort.value = radio.dataset.value) });

  // ───────────── the typed question ─────────────

  /** The typed box is as tall as what is typed in it, up to the ceiling its stylesheet sets; past that it scrolls. */
  function fit() {
    el.words.style.height = "auto";
    // A box that is not drawn has no height to measure, and keeps the one its stylesheet gives it.
    el.words.style.height = el.words.scrollHeight ? `${el.words.scrollHeight}px` : "";
  }
  /** Send is the filled button only when there is something to send: a call that is live, and words in the box. */
  function ready() {
    el.send.disabled = el.words.disabled || el.words.value.trim() === "";
  }
  el.words.addEventListener("input", () => {
    fit();
    ready();
  });
  page.addEventListener("resize", fit);
  // Enter sends, and Shift with Enter makes a line. Enter that picks a word while one is being composed does neither.
  el.words.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!el.send.disabled) el.say.requestSubmit();
  });
  el.say.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!onAsk(el.words.value)) return;
    el.words.value = "";
    forgive();
    fit();
    ready();
    // Where the keyboard is on the screen it goes away with the question, so what it covered comes back.
    if (matchMedia("(pointer: coarse)").matches) el.words.blur();
  });

  // ───────────── the lines that carry a name ─────────────

  /**
   * Who sees the camera's picture, beside its preview: the model's name as the page shows it, in full where
   * there is room and in a few words where there is not (the stylesheet shows one of the two).
   */
  function note() {
    if (!el.selfNote || !modelName) return;
    const model = modelName();
    if (!model) {
      el.selfNote.textContent = "No model is connected, so nothing looks at this.";
      return;
    }
    el.selfNote.replaceChildren(
      make("span", "self-note-long", `${model} gets one picture from your camera each time you ask. ${personaName()} can't see you.`),
      make("span", "self-note-short", "The model sees this"),
    );
  }

  function named() {
    const name = personaName();
    el.words.placeholder = picked ? `Ask ${name} about ${about(picked)}…` : `Or type to ${name}…`;
    el.words.setAttribute("aria-label", `Type a question to ${name}`);
    note();
  }

  return {
    tray,
    camera,
    effort: () => el.effort.value,
    setLive(live) {
      el.words.disabled = !live;
      ready();
      named();
    },
    named,
    problem,
    pick(pick) {
      // A pick with no kind is lines of a file.
      picked = pick && { kind: "lines", ...pick };
      tray.pick(picked && chipped(picked) ? picked : null);
      named();
    },
    dragging: lift,
  };
}
