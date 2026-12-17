/**
 * The built files of one page of this app: the page itself, and every built
 * file it is made of.
 *
 * A build writes its pages at the top of one folder and what they load under
 * `assets/` there, each under a name made from its contents. A built file is
 * one page's when the page names it, or when a file that is the page's names
 * it: its script, the chunks that script loads, its sheets and what those
 * draw with. The build's other pages, and what only they load, are not.
 *
 * The files are read whole and handed over whole. Whoever answers with one
 * opens no file to do it.
 */
import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";

/** What each kind of built file is served as. */
const TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
});
const typeOf = (name) => TYPES[extname(name)] ?? "application/octet-stream";

/** The kinds of built file that name others: a page, a script, a sheet. */
const NAMES_OTHERS = /\.(?:html|js|css)$/;
/** A built file's name as a request may write it (`route.js`): any other could not be asked for. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** What a name goes on with: `text` names a file only where its name ends. */
const MORE = /[A-Za-z0-9._-]/;

/** A file's bytes, or `null` for one that is not there or cannot be read. */
async function bytesOf(path) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

/**
 * Whether `text` names the built file `name`: as the last part of a path, and as the whole of that part.
 *
 * @param {string} text
 * @param {string} name
 */
function names(text, name) {
  const written = `/${name}`;
  for (let at = text.indexOf(written); at !== -1; at = text.indexOf(written, at + 1)) {
    const next = text[at + written.length];
    if (next === undefined || !MORE.test(next)) return true;
  }
  return false;
}

/**
 * @typedef {{type: string, bytes: Buffer}} Built a built file: what it is served as, and all of it
 */

/**
 * The built files of the page `page`, by the path each is asked for at: `/` for the page itself, and
 * `/assets/<name>` for each built file that is its. A page that is not built has none.
 *
 * @param {string} directory the folder the build writes into
 * @param {string} page the page's file there, such as `hand.html`
 * @returns {Promise<Map<string, Built>>}
 */
export async function builtPage(directory, page) {
  const files = new Map();
  const html = await bytesOf(join(directory, page));
  if (html === null) return files;
  files.set("/", { type: typeOf(page), bytes: html });
  let assets = [];
  try {
    assets = (await readdir(join(directory, "assets"))).filter((name) => NAME.test(name));
  } catch {
    // A build with nothing under `assets/`: the page stands alone.
  }
  // Each file found is read for the names of others, until no new name turns up.
  const unread = [html];
  while (unread.length > 0) {
    const text = unread.pop().toString("latin1");
    for (const name of assets) {
      const path = `/assets/${name}`;
      if (files.has(path) || !names(text, name)) continue;
      const bytes = await bytesOf(join(directory, "assets", name));
      if (bytes === null) continue;
      files.set(path, { type: typeOf(name), bytes });
      if (NAMES_OTHERS.test(name)) unread.push(bytes);
    }
  }
  return files;
}
