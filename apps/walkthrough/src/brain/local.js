/**
 * Whether a request is this computer's: sent from this computer, to this
 * server by one of its local names, by the page this server served.
 *
 * More than the person at this computer can reach the server. It may be
 * deployed, and any page open in a browser here can send a request to
 * localhost: with a picture, a script, a frame or a link, none of which
 * asks first. Five things a request carries tell those apart:
 *
 * - its socket's remote address is this computer's own;
 * - its Host header names localhost, which a page whose name was pointed at
 *   this computer cannot say: its requests carry the name it was loaded by;
 * - no proxy has marked it as passed on. A proxy or a tunnel that runs on
 *   this computer sends what came from elsewhere, and its requests arrive
 *   from this computer too. One that keeps the name it was reached by is
 *   known by its Host; one that writes localhost in its place is known by
 *   what it writes to say whom it speaks for (Forwarded, Via,
 *   X-Forwarded-For and the like);
 * - what it says of the page that sent it names no other: its Origin, which
 *   a browser writes on what a page of another origin sends and on every
 *   POST; its Sec-Fetch-Site, the browser's own word for where that page
 *   stands to this server; and its Referer;
 * - it shows that this server's page sent it. A browser's word for that is
 *   Sec-Fetch-Site: same-origin, or the server's own origin as the Origin.
 *   A browser that writes neither on a GET (Safari before 16.4) sends the
 *   same bare request for this server's page as for a picture on another
 *   site's, so the page writes a mark of its own on what it asks
 *   (`PAGE_MARK`). A page of another site cannot write a header like it
 *   without asking the server first, and the server answers no such asking.
 *
 * Nothing a request says of itself makes it this computer's when its socket
 * or its Host say otherwise: any client can write a proxy's mark or the
 * page's, or leave the browser's off, and gains nothing by it that it did
 * not have. So two things cannot be told from this computer's own browser:
 * whatever on this computer passes requests on to the port and marks
 * nothing, since whoever reaches it can write localhost as the Host; and
 * the programs of other people who have accounts on this computer. A server
 * that either can reach is started with the projects closed.
 */

/** The remote address of a socket opened from this computer. */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** A Host header that names this computer: localhost, 127.0.0.1 or [::1], on any port. */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

/** What a browser marks a request with when the page that sent it is this server's own. */
const OWN_SITE = "same-origin";

/**
 * What this server's page writes on each request it makes about a project: the header's name, as Node gives
 * it, and its word.
 */
export const PAGE_MARK = Object.freeze({ name: "x-walkthrough", value: "page" });

/**
 * The headers a proxy writes on a request it passes on, to say whom it speaks for or that it was there, by their
 * names as Node gives them: the standard two, the family that came before them, and the ones the common tunnels
 * and front doors write of their own.
 */
const PASSED_ON = /^(?:forwarded|via|x-forwarded-.+|x-real-ip|x-original-.+|cf-connecting-ip|true-client-ip)$/;

/**
 * @typedef {object} Carried what a request carries that says where it came from
 * @property {string} [remote] its socket's remote address
 * @property {string} [host] its Host header
 * @property {string} [origin] its Origin header, when it sent one
 * @property {number} [port] the port it arrived on
 * @property {string} [site] its Sec-Fetch-Site header, when its browser wrote one: where the page that sent it
 *   stands to the address it was sent to
 * @property {string} [referer] its Referer header, when it sent one: the address of the page that sent it
 * @property {boolean} [marked] whether it carries the mark this server's page writes
 * @property {boolean} [passed] whether a proxy marked it as passed on
 */

/**
 * What `req` carries.
 *
 * @param {import("node:http").IncomingMessage} req
 * @returns {Carried}
 */
export function carriedBy(req) {
  const headers = req.headers ?? {};
  return {
    remote: req.socket?.remoteAddress,
    host: headers.host,
    origin: headers.origin,
    port: req.socket?.localPort,
    site: headers["sec-fetch-site"],
    referer: headers.referer,
    marked: headers[PAGE_MARK.name] === PAGE_MARK.value,
    passed: Object.keys(headers).some((name) => PASSED_ON.test(name)),
  };
}

/** The origin of an address, or `null` for what is no address. */
function originOf(address) {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

/**
 * @param {Carried} carried
 * @param {object} [options]
 * @param {boolean} [options.signed] the request must say its origin, as one that changes what the server keeps must
 * @returns {boolean}
 */
export function isLocal({ remote, host, origin, port, site, referer, marked = false, passed = false }, { signed = false } = {}) {
  if (!LOOPBACK.has(remote)) return false;
  const named = typeof host === "string" ? LOCAL_HOST.exec(host) : null;
  if (!named) return false;
  if (passed) return false;
  // The origin of the address the request was sent to. The server speaks plain HTTP, and an origin leaves port 80 unsaid.
  const own = `http://${named[1].toLowerCase()}${port === 80 ? "" : `:${port}`}`;
  // Whatever it says of the page that sent it must name this server's.
  if (site !== undefined && site !== OWN_SITE) return false;
  if (origin !== undefined && origin !== own) return false;
  if (referer !== undefined && originOf(referer) !== own) return false;
  // And something must say that this server's page sent it: the browser, or the page itself.
  if (site === undefined && origin === undefined && !marked) return false;
  return origin !== undefined || !signed;
}
