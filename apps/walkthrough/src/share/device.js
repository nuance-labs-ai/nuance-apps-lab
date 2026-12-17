/**
 * The handheld's side of a board shown on it: how its page gets in, what it
 * keeps, and how it asks.
 *
 * A phone or a tablet is let in by the code on the other screen. Scanned,
 * the code is the fragment of this page's address, which no server is sent:
 * this module takes it out of the address before anything else, as the page
 * loads and whenever a link reaches a tab that is already open. Typed, it
 * comes from a field. Either way it is given once (`POST /join`) for a token
 * of this device's own, which is kept for this tab alone (`sessionStorage`),
 * so that a tab the phone put aside and loads again is still in. Everything
 * the page asks from then on carries the token in the `Authorization` header
 * (`fetch`). The token is written nowhere else: never in an address.
 *
 * A code that came with the address is the page's to show, and the
 * person's to give: a page of another site can send a browser to this
 * address with a code of its own choosing, and so spend the tries of the
 * code that stands, but it cannot press. The page gives a code (`join`)
 * only when the person presses for it.
 *
 * One thing goes back to the other screen: what the person points at
 * (`pick`), one request at a time and the newest only.
 *
 * It keeps the token, what this device is called on the other screen and
 * the project's name, and draws nothing.
 */

/** The one thing kept for this tab: the token, with who this device is and the project's name. */
const KEPT = "walkthrough-hand";
/** A code as it is scanned: the whole fragment of the address. */
const SCANNED = /^#(\d{6})$/;
/** How long a code may be on its way with no answer before the try is let go: as long as a feed's first asking. */
const JOIN_MS = 10_000;

const word = (value) => (typeof value === "string" ? value : "");

/**
 * The code an address carries in its fragment.
 *
 * @param {string} hash as `location.hash` gives it
 * @returns {string|null} six digits, or `null` for an address that carries no code
 */
export const codeIn = (hash) => SCANNED.exec(word(hash))?.[1] ?? null;

/**
 * The code in what a person typed: its six digits, however they were spaced.
 *
 * @param {unknown} typed
 * @returns {string|null} `null` for what is not six digits
 */
export function codeFrom(typed) {
  const digits = word(typed).replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * @typedef {"code"|"joining"|"in"|"out"} State how the device stands: it needs a code; a code is being given;
 *   it holds a token; or it was in and is in no more
 *
 * @typedef {{ok: true, device: {id: string, name: string}, project: {name: string}}
 *   | {ok: false, status: number, code: string, error: string, left?: number}} Joined how a code was answered:
 *   who this device is on the other screen and the project on its board; or the answer's status (0 when the
 *   other screen was not reached or did not answer in ten seconds, or the code was not six digits), the
 *   server's code for the refusal (`wrong`, `spent`, `full`, `too_often`, `ended`), its sentence for it, and
 *   with `wrong` how many tries are left
 */

/**
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {{hash: string, pathname: string, search: string}} [options.location] this page's address
 * @param {{state: unknown, replaceState: (state: unknown, title: string, address: string) => void}} [options.history]
 *   where the code is taken out of the address
 * @param {{addEventListener?: Function}} [options.page] where the page is told that its address changed
 * @param {{getItem: Function, setItem: Function, removeItem: Function}|null} [options.storage] where the token is
 *   kept for this tab; left out, the tab's own. A browser that keeps nothing stays in until it is loaded again
 * @param {() => boolean} [options.touch] whether this device is touched: the other screen names an iPad by it
 * @param {(state: State) => void} [options.onState]
 * @param {(code: string) => void} [options.onScanned] a link with a code reached this tab while it was open:
 *   the code is out of the address already, and is the page's to show
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{scanned: string|null, state: State, why: string, device: {id: string, name: string}|null,
 *   project: {name: string}|null, join: (code: unknown) => Promise<Joined>,
 *   fetch: (route: string, init?: RequestInit) => Promise<Response>, pick: (pick: object|null) => Promise<boolean>,
 *   out: (why: string) => void}}
 *   `scanned` is the code the address carried as the page loaded. `state` is how the device stands, and `why`
 *   why it is out.
 *   `device` and `project` are what the other screen calls this device and the project on its board, while it
 *   is in. `join` gives a code. `fetch` asks the other screen's listener with the token: an answer that says
 *   the token is good no more (401) puts the device out, and with no token it is answered 401 here. `pick`
 *   says what the person points at, or `null` for nothing: it settles when nothing waits to be sent, with
 *   whether the newest was taken. `out` is told why the board's feed ended: the token is forgotten, unless the
 *   feed only gave way to another tab of this device's (`another`)
 */
export function createDevice({
  fetch = (...request) => globalThis.fetch(...request),
  location = globalThis.location,
  history = globalThis.history,
  page = globalThis,
  storage,
  touch = () => globalThis.matchMedia?.("(any-pointer: coarse)").matches === true,
  onState = () => {},
  onScanned = () => {},
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
} = {}) {
  /**
   * The code the address carries, taken out of it. Whatever the fragment was, it is in the address no longer,
   * and in no history entry this page writes.
   */
  function taken() {
    const code = codeIn(location?.hash);
    if (location?.hash) history?.replaceState?.(history.state ?? null, "", `${location.pathname}${location.search}`);
    return code;
  }
  // The code leaves the address before anything else happens.
  const scanned = taken();
  // A link that is scanned, or opened, in a tab already at this address changes the fragment and loads nothing.
  page?.addEventListener?.("hashchange", () => {
    const code = taken();
    if (code !== null) onScanned(code);
  });

  /** Where the token is kept, or `null` in a browser that gives a page nowhere to keep it. */
  const store = () => {
    try {
      return storage === undefined ? globalThis.sessionStorage : storage;
    } catch {
      return null;
    }
  };
  function read() {
    try {
      const kept = JSON.parse(store()?.getItem(KEPT) ?? "null");
      return kept && typeof kept.token === "string" && kept.token !== "" ? { token: kept.token, device: kept.device ?? null, project: kept.project ?? null } : null;
    } catch {
      return null;
    }
  }
  function write(kept) {
    try {
      if (kept) store()?.setItem(KEPT, JSON.stringify(kept));
      else store()?.removeItem(KEPT);
    } catch {
      // Kept in memory alone.
    }
  }

  /** What this device holds while it is in: its token, who it is and the project's name. */
  let held = read();
  /** @type {State} */
  let state = held ? "in" : "code";
  let why = "";
  /** The pick that waits to be sent, and the sending under way. */
  let waiting = null;
  let sending = null;

  function set(next) {
    if (state === next) return;
    state = next;
    onState(next);
  }

  /** The device is in no more: the token is forgotten here and in the tab. */
  function leave(reason) {
    held = null;
    write(null);
    why = reason;
    set("out");
  }

  /** A request of the device's own: it carries the token, and nothing of it is cached or told to another page. */
  function ask(route, init = {}) {
    const sent = held?.token;
    if (!sent) return Promise.resolve(new Response(null, { status: 401 }));
    return fetch(route, { ...init, cache: "no-store", referrerPolicy: "no-referrer", headers: { ...init.headers, authorization: `Bearer ${sent}` } }).then((response) => {
      if (response.status === 401 && held?.token === sent) leave("refused");
      return response;
    });
  }

  /** Send what waits, one request at a time: of the picks made while one is on its way, only the newest goes. */
  async function send() {
    let took = false;
    while (waiting) {
      const { pick } = waiting;
      waiting = null;
      try {
        took = (await ask("/pick", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pick }) })).ok;
      } catch {
        took = false;
      }
    }
    sending = null;
    return took;
  }

  return {
    scanned,
    get state() {
      return state;
    },
    get why() {
      return why;
    },
    get device() {
      return held?.device ?? null;
    },
    get project() {
      return held?.project ?? null;
    },
    async join(given) {
      const code = codeFrom(given);
      if (code === null) return { ok: false, status: 0, code: "unread", error: "" };
      set("joining");
      // A network that answers nothing would leave the code on its way for good: the try ends by itself.
      const stopper = new AbortController();
      const late = setTimeout(() => stopper.abort(), JOIN_MS);
      let response;
      let answer;
      try {
        response = await fetch("/join", { method: "POST", cache: "no-store", referrerPolicy: "no-referrer", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, touch: touch() }), signal: stopper.signal });
        answer = await response.json().catch(() => null);
      } catch {
        set(held ? "in" : "code");
        return { ok: false, status: 0, code: "", error: "" };
      } finally {
        clearTimeout(late);
      }
      if (response.ok && word(answer?.token) !== "") {
        held = { token: answer.token, device: { id: word(answer.device?.id), name: word(answer.device?.name) }, project: { name: word(answer.project?.name) } };
        write(held);
        why = "";
        set("in");
        return { ok: true, device: held.device, project: held.project };
      }
      // A code that was refused leaves a device that was in where it was.
      set(held ? "in" : "code");
      return { ok: false, status: response.status, code: word(answer?.code), error: word(answer?.error), ...(Number.isInteger(answer?.left) ? { left: answer.left } : {}) };
    },
    fetch: ask,
    pick(pick) {
      waiting = { pick };
      sending ??= send();
      return sending;
    },
    out(reason) {
      if (reason !== "another" && held) leave(word(reason) || "ended");
    },
  };
}
