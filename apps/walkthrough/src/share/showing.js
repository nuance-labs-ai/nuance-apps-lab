/**
 * The large screen's side of showing its board on a phone or a tablet.
 *
 * The page asks the server whether it may show its board (`GET /share`).
 * When the person asks for it, the page begins a sharing (`POST /share`):
 * the server opens a listener for it and says what the large screen shows,
 * an address, a code that lets one device in, and who is in. The sharing has
 * a name that the server tells nobody else. This module says that name, and
 * the page's own mark, in everything it asks about the sharing from then on
 * (`fetch`), so that no other module writes either. It holds the sharing's
 * stream open (`GET /share/events`) for as long as the board is shown: what
 * happens to the sharing is told there, and the server ends a sharing whose
 * page has let go of it. A stream that stays let go for some seconds, as
 * when the server stopped, is said (`onHearing`): what the page was last
 * told of the sharing may be so no more.
 *
 * A sharing does not outlive its page: as the page goes, it says so.
 *
 * It keeps one thing, the sharing as the server last told it, and draws
 * nothing.
 */
import { PAGE_MARK } from "../brain/local.js";
import { readEvents } from "../events.js";

/** Where the server takes what the page asks about showing its board. */
const SHARE = "/share";
/** The header the page names its sharing in. */
const NAME = "x-walkthrough-share";
/** How long the page waits before it holds its stream again after it dropped, at first and at most. */
const RETRY_MS = [250, 2_000];
/** How long the stream may be let go before the page says that it cannot tell how the showing stands. */
const DEAF_MS = 4_000;

/**
 * @typedef {import("../brain/share.js").Told} Told
 *
 * @typedef {Told["devices"][number]} Device a phone or a tablet that was let in: `{id, name, at, since, online}`
 *
 * @typedef {{kind: "part", id: string} | {kind: "link", from: string, to: string}
 *   | {kind: "stop", walk: string, stop: number} | {kind: "lines", path: string, start: number, end: number}} Pick
 *   what was pointed at on a device, as the board takes a pick (`../board/place.js`)
 *
 * @typedef {"stopped"|"taken"|"left"|"moved"|"idle"|"guessed"|"ended"} Why why a sharing is on no more: the
 *   person stopped it; another tab began one; this page went; the computer left the network; no device was in
 *   touch for half an hour; wrong codes were tried too often; or the server only said that it is over. A
 *   server that stops says nothing: the page's stream breaks, and when the server is back it answers that the
 *   sharing is over
 *
 * @typedef {{ok: true, told: Told} | {ok: false, status: number, code: string, error: string}} Answer how the
 *   server answered: the sharing as it now stands; or the answer's status (0 when the server was not
 *   reached), its code for the refusal and its sentence for it, each empty when it gave none
 */

const word = (value) => (typeof value === "string" ? value : "");
const isTold = (answer) => Boolean(answer) && typeof answer.share === "string" && typeof answer.address === "string" && Array.isArray(answer.devices);

/**
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {<Fields extends object>(fields: Fields) => Fields} [options.body] a request's body with the page's
 *   project in it (`project.js`): the board that is shown is that project's
 * @param {{addEventListener?: Function}} [options.page] where the page says that it is going
 * @param {(told: Told) => void} [options.onBegin] a sharing began: the page's sending begins here
 *   (`publish.js`), and ends in `onEnd`
 * @param {(told: Told|null) => void} [options.onChange] the sharing changed in any way: it began, a device
 *   joined or left, a code was made or spent, it ended (`null`)
 * @param {(op: "joined"|"online"|"offline"|"removed", device: Device) => void} [options.onDevice] a device was
 *   let in, follows the board, follows it no more, or was put out
 * @param {(left: number) => void} [options.onWrong] someone tried a wrong code: the standing code has `left`
 *   tries left
 * @param {(device: string, pick: Pick|null) => void} [options.onPick] the device with this id points at
 *   something, or at nothing any more
 * @param {(hears: boolean) => void} [options.onHearing] whether the page hears of the sharing changed: its
 *   stream has been let go for some seconds, as when the server stopped, and what the page last heard may
 *   be so no more (`false`); or it is held again (`true`)
 * @param {(why: Why) => void} [options.onEnd] the sharing is on no more
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{offered: () => Promise<boolean>, told: () => Told|null, begin: (how?: {address?: string}) => Promise<Answer>,
 *   stop: () => Promise<void>, renew: () => Promise<Answer>, withdraw: () => Promise<Answer>,
 *   remove: (device: string) => Promise<Answer>, fetch: (route: string, init?: RequestInit) => Promise<Response>}}
 *   `offered` asks whether the server lets this page show its board, and never rejects. `told` is the sharing
 *   as the server last told it, `null` with none. `begin` begins one, on the address given when the person
 *   chose one of `told().others`; while one is on it answers that one. `stop` ends it. `renew` makes a new
 *   code, for another device or after one ran out; `withdraw` throws the standing code away; `remove` puts a
 *   device out. `fetch` asks the server a route about the sharing that is on (`/share/feed`), naming it: with
 *   none on it is answered 410 here
 */
export function createShowing({
  fetch = (...request) => globalThis.fetch(...request),
  body = (fields) => fields,
  page = globalThis,
  onBegin = () => {},
  onChange = () => {},
  onDevice = () => {},
  onWrong = () => {},
  onPick = () => {},
  onHearing = () => {},
  onEnd = () => {},
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
} = {}) {
  /** @type {Told|null} */
  let told = null;
  /** Whether the page has been said to hear of the sharing no more, and the timer that says so. */
  let deaf = false;
  let deafening = 0;

  /** The stream is held, or the sharing is over: what the page was told stands again, or matters no more. */
  function hearing() {
    clearTimeout(deafening);
    deafening = 0;
    if (!deaf) return;
    deaf = false;
    onHearing(true);
  }

  /** The stream was let go: when it stays so, the page says that it cannot tell how the sharing stands. */
  function unheard() {
    if (deaf || deafening) return;
    deafening = setTimeout(() => {
      deafening = 0;
      deaf = true;
      onHearing(false);
    }, DEAF_MS);
  }
  /** The server's word on whether this page may show its board, asked for once. */
  let offered = null;
  /** The sharing being begun, while the server has not answered. */
  let beginning = null;
  /** What lets go of the stream that is held, and what cuts short the wait before it is held again. */
  let stream = null;
  let wake = () => {};
  let retry = 0;

  /** A request's settings with the page's mark among its headers, and the sharing's name when it has one. */
  const marked = (init = {}, name = "") => ({ ...init, headers: { ...init.headers, [PAGE_MARK.name]: PAGE_MARK.value, ...(name ? { [NAME]: name } : {}) } });

  /** What the server answered; `null` when it was not reached. */
  async function ask(route, init, name) {
    try {
      const response = await fetch(route, marked(init, name));
      return { ok: response.ok, status: response.status, answer: await response.json().catch(() => null) };
    } catch {
      return null;
    }
  }
  const refusal = (got) => ({ ok: false, status: got?.status ?? 0, code: word(got?.answer?.code), error: word(got?.answer?.error) });

  function put(next) {
    told = next;
    onChange(told);
  }

  /** The sharing is on no more: its stream is let go, and whoever listens is told why. */
  function finish(why) {
    if (!told) return;
    told = null;
    stream?.abort();
    stream = null;
    clearTimeout(retry);
    wake();
    hearing();
    onChange(null);
    onEnd(why);
  }

  /** One event of the sharing's stream. */
  function hear(event) {
    if (!told) return;
    if (event.type === "state" && isTold(event)) {
      const { type: _type, ...now } = event;
      put(now);
    } else if (event.type === "device" && event.device) {
      const known = told.devices.some((one) => one.id === event.device.id);
      const devices = event.op === "removed" ? told.devices.filter((one) => one.id !== event.device.id) : known ? told.devices.map((one) => (one.id === event.device.id ? event.device : one)) : [...told.devices, event.device];
      put({ ...told, devices });
      onDevice(event.op, event.device);
    } else if (event.type === "code" && event.op === "spent") {
      // A code that was spent before a newer one was made says nothing of the newer one.
      if (event.code === undefined || event.code === told.code) put({ ...told, code: null, link: null, expires: null });
    } else if (event.type === "code" && event.op === "wrong") onWrong(event.left);
    else if (event.type === "reached") put({ ...told, reached: true });
    else if (event.type === "pick") onPick(event.device, event.pick ?? null);
    else if (event.type === "end") finish(word(event.why) || "ended");
  }

  /** Hold the stream of the sharing named `name` open for as long as that sharing is on. */
  async function hold(name) {
    let wait = RETRY_MS[0];
    while (told?.share === name) {
      const mine = new AbortController();
      stream = mine;
      try {
        const response = await fetch(`${SHARE}/events`, marked({ signal: mine.signal }, name));
        if (response.ok && response.body) {
          wait = RETRY_MS[0];
          hearing();
          await readEvents(response, hear);
        } else if (response.status === 403 || response.status === 410) {
          // The server answers this page no more, or the sharing is over: asking again would be told the same.
          if (told?.share === name) finish("ended");
        }
      } catch {
        // The stream dropped, or was let go: it is held again below while the sharing is on.
      }
      if (told?.share !== name) return;
      unheard();
      await new Promise((done) => {
        wake = done;
        retry = setTimeout(done, wait);
      });
      wait = Math.min(wait * 2, RETRY_MS[1]);
    }
  }

  /** Ask the server to change the sharing that is on, and keep what it says the sharing now is. */
  async function change(route, init) {
    const name = told?.share;
    if (!name) return { ok: false, status: 410, code: "ended", error: "" };
    const got = await ask(route, init, name);
    if (got?.ok && isTold(got.answer)) {
      if (told?.share === name) put(got.answer);
      return { ok: true, told: got.answer };
    }
    // The server says this sharing is over, and its stream may not have said so yet.
    if (got?.status === 410 && told?.share === name) finish("ended");
    return refusal(got);
  }

  // The page is going, to another address or for good: the server is told while it can be. What it is not told
  // it learns when the stream has been closed for ten seconds.
  page.addEventListener?.("pagehide", () => {
    const name = told?.share;
    if (!name) return;
    void ask(SHARE, { method: "DELETE", keepalive: true }, name);
    finish("left");
  });

  return {
    offered() {
      offered ??= ask(SHARE).then((got) => {
        // A server that could not say is asked again the next time.
        if (!got?.ok) offered = null;
        return got?.ok === true && got.answer?.open === true;
      });
      return offered;
    },
    told: () => told,
    begin({ address } = {}) {
      if (told) return Promise.resolve({ ok: true, told });
      beginning ??= (async () => {
        const got = await ask(SHARE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body(address ? { address } : {})) });
        beginning = null;
        if (!got?.ok || !isTold(got.answer)) return refusal(got);
        told = got.answer;
        void hold(told.share);
        onBegin(told);
        onChange(told);
        return { ok: true, told };
      })();
      return beginning;
    },
    async stop() {
      const name = told?.share;
      if (!name) return;
      finish("stopped");
      await ask(SHARE, { method: "DELETE" }, name);
    },
    renew: () => change(`${SHARE}/code`, { method: "POST" }),
    withdraw: () => change(`${SHARE}/code`, { method: "DELETE" }),
    remove: (device) => change(`${SHARE}/remove`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device }) }),
    fetch(route, init) {
      const name = told?.share;
      // A sharing that is not on takes nothing: this is what the server would answer.
      if (!name) return Promise.resolve(new Response(null, { status: 410 }));
      return fetch(route, marked(init, name));
    },
  };
}
