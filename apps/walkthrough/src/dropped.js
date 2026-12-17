/**
 * Where a file the person dropped on the page is read from. The server's
 * view of the code and the page's own both name it this way, so a stop of a
 * walkthrough in a dropped file finds it on either side.
 */

/** The folder a dropped file is read from, with its slash. */
const FOLDER = "dropped/";

/**
 * The path a dropped file is said by to a screen that is not given the file: it names none, and where a path
 * is read out it reads as words. No dropped file is read by it: a name's spaces fold to dashes (`droppedPath`).
 */
export const ATTACHED = `${FOLDER}an attached file`;

/**
 * The path a dropped file is read by. The name keeps its letters and digits, in whatever script they are
 * written, so two files named in Chinese or in Arabic stay two files; everything else folds to a dash. It is
 * cut by character, never through one.
 *
 * @param {string} name the file's name as the person's system gave it
 * @returns {string} `dropped/<name>`
 */
export function droppedPath(name) {
  const kept = String(name)
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, "-")
    .replace(/^-+/, "");
  return `${FOLDER}${[...kept].slice(0, 80).join("") || "file"}`;
}

/**
 * The name of a dropped file, from the path it is read by.
 *
 * @param {string} path
 * @returns {string|null} `null` for a path that is not a dropped file's
 */
export function droppedName(path) {
  return path.startsWith(FOLDER) ? path.slice(FOLDER.length) : null;
}
