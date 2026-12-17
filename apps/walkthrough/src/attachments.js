/**
 * What the person gives the model to look at: files picked, pasted or
 * dropped, the one thing they pointed at on the board (a part or a link of
 * the map, a stop, lines of a file), and a picture from their camera when
 * they turned it on. Nothing here goes to the persona; it travels with the
 * next question to the brain (`brain/ask.js` says what a request may carry).
 * Which picks the tray is given to show is the composer's to say.
 */
import { droppedPath } from "./dropped.js";
import { forgetName, pickName } from "./names.js";

/** The most files that wait for one question. */
const TRAY_MAX = 5;
/** The longest edge an image is sent at, in pixels. */
const IMAGE_EDGE = 1568;
const PDF_MAX = 15_000_000;
const TEXT_MAX = 250_000;

/** A size as it is said: "312 KB", "1.2 MB". */
const sized = (bytes) => (bytes < 999_500 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

// Why a file cannot be attached, each ending with what to do.
const FULL = `You can attach up to ${TRAY_MAX} files at a time. Remove one to add another.`;
const unread = (name) => `${name} couldn't be read. If it is a picture, try it as a JPEG or PNG.`;
const notText = (name) => `${name} can't be read here. Try an image, a PDF or a text file.`;
const tooBig = (name) => `${name} is over 15 MB, which is too big to attach.`;
const tooLong = (name, bytes) => `${name} is ${sized(bytes)}. Text files can be up to 250 KB. Attach the part you want to ask about.`;
// What a file did to an earlier one, which is not a reason it cannot be attached.
const replaced = (name) => `${name} replaced the earlier file with the same name. Rename one to attach both.`;

/**
 * Whether two attachments are one file to the code. A text file joins the code under its name (`droppedPath`),
 * where a name holds one file, so two text files whose names fold to one path are one. Pictures and PDFs are
 * only looked at, and stay apart whatever they are called: every pasted picture has the same name.
 */
const sameFile = (one, other) => one.kind === "text" && other.kind === "text" && droppedPath(one.name) === droppedPath(other.name);

/**
 * What a pick of files does to the tray: which attachments wait on it afterwards, which of them are new, and
 * what is to be said beside it. A text file whose name the code already keeps a file under takes that file's
 * place, on the tray too when the earlier one still waits there, and says so. A file there is no room for
 * says so.
 *
 * @param {object[]} held the attachments that wait on the tray
 * @param {(object|string)[]} made what became of each picked file, in order: an attachment, or the sentence
 *   that says why it is not one
 * @param {Set<string>} kept the path of every text file the tray has taken on; the ones that land are added
 * @returns {{held: object[], added: object[], problems: string[]}}
 */
export function landed(held, made, kept) {
  let waiting = held;
  let added = [];
  const problems = [];
  for (const one of made) {
    if (typeof one === "string") {
      problems.push(one);
      continue;
    }
    // One of the same name that still waits gives its place up, whether it came with this pick or before it.
    const others = waiting.filter((other) => !sameFile(other, one));
    // Another pick may have landed while this one was read.
    if (others.length >= TRAY_MAX) {
      problems.push(FULL);
      continue;
    }
    if (one.kind === "text") {
      const path = droppedPath(one.name);
      if (kept.has(path)) problems.push(replaced(one.name));
      kept.add(path);
    }
    added = [...added.filter((other) => others.includes(other)), one];
    waiting = [...others, one];
  }
  return { held: waiting, added, problems };
}

/**
 * Why a folder cannot be attached.
 *
 * @param {string} name the folder's name
 * @returns {string}
 */
export const folderLine = (name) => `${name} is a folder. Drop the files inside it, up to ${TRAY_MAX} at a time.`;

const base64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Whatever can be drawn, as a JPEG no larger than the model reads well. */
async function jpeg(source, width, height) {
  const scale = Math.min(1, IMAGE_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("the image could not be read");
  return base64(blob);
}

/**
 * A file as an attachment, or a sentence saying why it cannot be one.
 *
 * What a file is is decided by what is in it, as the server decides: a picture is drawn, a PDF is sent whole,
 * and anything else is text when it reads as text, whatever it is called. Most code arrives with no type at
 * all, and a drawing in SVG is its markup.
 *
 * @param {File} file
 * @returns {Promise<{kind: "image", name: string, mediaType: string, data: string}
 *   | {kind: "pdf", name: string, data: string} | {kind: "text", name: string, text: string} | string>}
 */
export async function attachmentFrom(file) {
  const name = file.name || "pasted image";
  if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
    const bitmap = await createImageBitmap(file);
    return { kind: "image", name, mediaType: "image/jpeg", data: await jpeg(bitmap, bitmap.width, bitmap.height) };
  }
  if (file.type === "application/pdf") {
    if (file.size > PDF_MAX) return tooBig(name);
    return { kind: "pdf", name, data: await base64(file) };
  }
  // A file that is not text holds the NUL character somewhere near its start: the server's own test.
  const text = await file.slice(0, TEXT_MAX).text();
  if (text.includes("\u0000")) return notText(name);
  if (file.size > TEXT_MAX) return tooLong(name, file.size);
  return { kind: "text", name, text };
}

/**
 * What a drop or a paste carries: its files, and the names of the folders among them. A folder arrives looking
 * like a file with nothing in it, so each item is asked what it is, which only works while its event is being
 * handled.
 *
 * @param {DataTransfer|null|undefined} transfer the event's `dataTransfer` or `clipboardData`
 * @returns {{files: File[], folders: string[]}}
 */
export function carried(transfer) {
  const items = [...(transfer?.items ?? [])].filter((item) => item.kind === "file");
  if (items.length === 0) return { files: [...(transfer?.files ?? [])], folders: [] };
  const files = [];
  const folders = [];
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) folders.push(entry.name);
    else {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return { files, folders };
}

/**
 * @typedef {import("./names.js").Named & {clear: () => void}} Pick the one thing the person pointed at on the
 *   board, as the page names it, with `clear`, which lets it go where it is kept. One given with no `kind` is
 *   lines of a file
 */

/**
 * The tray: what waits to go with the next question. The files the person attached, each a chip with a button
 * that takes it off, and before them the one thing they pointed at on the board.
 *
 * @param {object} options
 * @param {HTMLElement} options.list where the chips are listed
 * @param {HTMLElement} [options.fallback] what takes the keyboard's focus when the chip that had it goes and
 *   no chip is left
 * @param {(attachments: object[]) => void} options.onAdded files went on the tray, as the attachments they became
 * @param {(problem: string) => void} options.onProblem a file could not be attached, or took the place of an
 *   earlier one of its name, in a sentence
 * @param {() => void} [options.onTaken] a question took the files
 */
export function createTray({ list, fallback, onAdded, onProblem, onTaken = () => {} }) {
  /** @type {object[]} */
  let held = [];
  /** @type {Pick|null} */
  let pick = null;
  /** Each attachment's chip, by the attachment, so a chip that stays is not made again. */
  const chips = new Map();
  /** The path of every text file the tray has taken on: where the code keeps it, a newer one of that name replaces it. */
  const kept = new Set();

  /** A chip: a name, which may be cut short, and beside it the button that takes it off, which never is. */
  function chip(className, label, onRemove) {
    const item = document.createElement("li");
    item.className = className;
    const name = document.createElement("span");
    name.className = "chip-name";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip-remove";
    remove.textContent = "✕";
    remove.addEventListener("click", () => {
      // The button goes with its chip. The chip that takes its place gets the focus it had.
      const focused = document.activeElement === remove;
      const at = [...list.querySelectorAll(".chip-remove")].indexOf(remove);
      onRemove();
      if (!focused) return;
      const left = [...list.querySelectorAll(".chip-remove")];
      (left[at] ?? left[at - 1] ?? fallback)?.focus();
    });
    item.append(name, remove);
    label(name, remove);
    return item;
  }

  const pointed = chip(
    "chip chip-pick",
    () => {},
    () => {
      const { clear } = pick;
      pick = null;
      draw();
      clear();
    },
  );

  function chipFor(attachment) {
    if (!chips.has(attachment)) {
      chips.set(
        attachment,
        chip(
          "chip",
          (name, remove) => {
            name.textContent = attachment.name;
            // The whole name, for a pointer that rests on one that was cut short.
            name.title = attachment.name;
            remove.setAttribute("aria-label", `Remove ${attachment.name}`);
          },
          () => {
            held = held.filter((one) => one !== attachment);
            draw();
          },
        ),
      );
    }
    return chips.get(attachment);
  }

  /** The chips as they should stand. One that stays is left where it is, so a focus on its button stays too. */
  function draw() {
    if (pick) {
      const name = pickName(pick);
      if (pick.kind === "link" && pick.from && pick.to) {
        // A link's arrow is a mark for the eye: it is read out as a word.
        const [arrow, word] = [document.createElement("span"), document.createElement("span")];
        arrow.textContent = "→";
        arrow.setAttribute("aria-hidden", "true");
        word.className = "visually-hidden";
        word.textContent = "to";
        pointed.firstChild.replaceChildren(`${pick.from} `, arrow, word, ` ${pick.to}`);
      } else pointed.firstChild.textContent = name;
      // The whole name, for a pointer that rests on one that was cut short.
      pointed.firstChild.title = name;
      pointed.lastChild.setAttribute("aria-label", forgetName(pick));
    }
    for (const attachment of [...chips.keys()]) {
      if (!held.includes(attachment)) chips.delete(attachment);
    }
    const wanted = [...(pick ? [pointed] : []), ...held.map(chipFor)];
    for (const child of [...list.children]) {
      if (!wanted.includes(child)) child.remove();
    }
    wanted.forEach((node, at) => {
      if (list.children[at] !== node) list.insertBefore(node, list.children[at] ?? null);
    });
    list.hidden = wanted.length === 0;
  }
  draw();

  return {
    /**
     * Read `files` onto the tray. Each that cannot go on it is said why in a sentence of its own, and a text
     * file that takes the place of an earlier one of its name says so. The tray, and what is said beside it,
     * change in one go once every file has been read, so the page is laid out again once for the whole pick
     * and not once for each file.
     *
     * @param {File[]} files
     */
    async add(files) {
      /** What became of each file, in order: an attachment, or the sentence that says why it is not one. */
      const made = [];
      for (const file of files) {
        // A tray with no room left reads no more files.
        if (held.length + made.filter((one) => typeof one !== "string").length >= TRAY_MAX) {
          made.push(FULL);
          break;
        }
        try {
          made.push(await attachmentFrom(file));
        } catch {
          made.push(unread(file.name || "That file"));
        }
      }
      const next = landed(held, made, kept);
      held = next.held;
      for (const problem of next.problems) onProblem(problem);
      draw();
      if (next.added.length > 0) onAdded(next.added);
    },
    /**
     * The one thing the person pointed at on the board, which goes with the next question: it is the tray's
     * first chip, in the person's own colour, until `null` says it was let go.
     *
     * @param {Pick|null} next
     */
    pick(next) {
      pick = next && { kind: "lines", ...next };
      draw();
    },
    /** Every file on the tray, which then holds none. What was pointed at is the board's to let go. */
    take() {
      const taken = held;
      held = [];
      draw();
      onTaken();
      return taken;
    },
    /** Put back what a failed request took, but for a file that one of the same name has replaced since. */
    restore(files) {
      held = [...files.filter((file) => !held.some((other) => sameFile(other, file))), ...held].slice(0, TRAY_MAX);
      draw();
    },
    get size() {
      return held.length;
    },
  };
}

/**
 * The person's camera, for the model to look through. It is opened here and
 * never published to the call, so the persona does not see it.
 *
 * @param {HTMLVideoElement} video shows the person what the camera sees: the whole picture, at its own shape
 * @param {object} [options]
 * @param {(on: boolean) => void} [options.onChange] the camera was turned on or off
 */
export function createCamera(video, { onChange = () => {} } = {}) {
  let stream = null;
  return {
    get on() {
      return stream !== null;
    },
    /** Open the camera. Rejects with the browser's own error when it cannot be opened, which says why. */
    async start() {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      // A camera that faces the person is shown as a mirror shows them; one that faces away is shown as it is.
      // The picture the model gets is never mirrored.
      const facing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
      video.dataset.facing = facing === "environment" ? "away" : "person";
      video.srcObject = stream;
      video.hidden = false;
      onChange(true);
      await video.play().catch(() => {});
    },
    stop() {
      const was = stream !== null;
      for (const track of stream?.getTracks() ?? []) track.stop();
      stream = null;
      video.srcObject = null;
      video.hidden = true;
      if (was) onChange(false);
    },
    /** What the camera sees now, as an attachment; `null` when it is off or has no picture yet. */
    async frame() {
      if (!stream || !video.videoWidth) return null;
      try {
        return { kind: "image", name: "camera", mediaType: "image/jpeg", data: await jpeg(video, video.videoWidth, video.videoHeight) };
      } catch {
        return null;
      }
    },
  };
}
