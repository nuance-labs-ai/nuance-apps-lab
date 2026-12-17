/**
 * Serving a built page. **This is not part of the token story.**
 *
 * It is here so that each example app's server does not carry its own copy of
 * the same twenty lines.
 * In a real deployment a CDN or your framework serves these files and you can
 * delete this.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".webp": "image/webp",
  // A browser compiles WebAssembly as it downloads only when it is served as application/wasm.
  ".wasm": "application/wasm",
};

/**
 * Serve files from one directory, and nothing outside it.
 *
 * @param {string} directory the built page, usually `public/`
 */
export function createStaticRoute(directory) {
  const root = resolve(directory);

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  return async function handleStatic(req, res) {
    // Strip the query before touching the path, or "?x" becomes a filename.
    const path = (req.url ?? "/").split("?")[0];
    const file = normalize(join(root, path === "/" ? "/index.html" : path));

    // The containment check needs the separator: without it, a sibling
    // directory whose name merely starts with the root's name would pass.
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403, { "content-type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: "no" }));
    }

    try {
      const found = await stat(file);
      if (!found.isFile()) throw new Error("not a file");
    } catch {
      res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: "not found" }));
    }

    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(res);
  };
}
