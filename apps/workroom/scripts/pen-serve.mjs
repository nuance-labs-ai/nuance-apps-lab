/**
 * Hands a built copy of the page to a browser from disk, for the pen's looks at it (pen-shots.mjs).
 *
 * Every request to the page's address here, which is nobody's, is answered with the file of that name from
 * the build's folder; every other request is refused and written down. No server is started and no port is
 * opened, so a look at the page can meet none of a call's routes.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";

/** Where the page seems to be, to itself. */
export const ORIGIN = "http://workroom.test";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
};

/**
 * @param {import("playwright").BrowserContext} context
 * @param {string} build the folder a build wrote the page into
 * @returns {Promise<string[]>} the addresses refused so far, added to as the page asks for more
 */
export async function serve(context, build) {
  const root = normalize(build.endsWith(sep) ? build : build + sep);
  const refused = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      // What the page carries in itself is its own.
      if (["data:", "blob:", "about:"].includes(url.protocol)) return route.continue();
      refused.push(url.href);
      return route.abort();
    }
    const file = join(root, normalize(decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
  return refused;
}
