/**
 * The way to the board on a phone or a tablet, on the call's page: one
 * button, and the sheet it opens.
 *
 * The button says how it stands in words: "Show on your phone" while the
 * board is shown on none, then that the page waits for one, then on which,
 * or on how many, and that one is let in when none of those let in shows the
 * board now. It stands at the end of the page's bar where a wide
 * window draws the bar, in words; everywhere else at the end of the board's
 * head, as a phone's outline alone with the words as its name, and the head
 * is drawn for it.
 *
 * The sheet lies over the board alone, as the sheet that opens a project
 * does, and never over the persona's picture. It has three faces. The first
 * asks, every time the board is shown on nothing: what a phone that is let
 * in may read, and the one press that begins. The second is a code to scan,
 * as large as the board's height lets it be, beside the address and the six
 * digits to type. The third is who is in, each with the way to put it out,
 * the way to let another in, and the way to stop.
 *
 * It keeps which face is up and what it was last told, and asks the server
 * nothing itself: what a press does is handed to it, and what the showing
 * is, it is told.
 */
import { QUIET, pathOf, qrOf } from "../qr.js";
import { showProblem, showingOver } from "../sentences.js";
import { createSheet } from "./sheet.js";

/** @typedef {import("../share/showing.js").Told} Told */
/** @typedef {import("../share/showing.js").Device} Device */
/** @typedef {import("../share/showing.js").Answer} Answer */
/** @typedef {import("../share/showing.js").Why} Why */

/** The window that has both columns and its bar, and the one whose bar gives its row to the board in a call (`../styles/layout.css`). */
export const WIDE = "(min-width: 860.1px) and (min-height: 500.1px)";
export const SHORT = "(max-height: 800px)";
/** How many phones and tablets may be in at once (`../brain/share.js`). */
const MOST = 4;
/** How long the code may wait for a phone before the sheet says what to check. */
const HELP_MS = 20_000;
/** How long a code that is good no more stays up before the sheet says that it ran out: a phone it let in is told of within that. */
const SPENT_MS = 400;

const SVG = "http://www.w3.org/2000/svg";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const drawn = (tag, attributes = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

/**
 * What a screen the board is shown on is, by the name the server gives it.
 *
 * @param {string} name "iPhone", "iPad", "Android phone", "Android tablet", "Mac", "Windows computer" or
 *   "Another device"
 * @returns {"phone"|"tablet"|"screen"}
 */
export const kindOf = (name) => (/phone/i.test(name) ? "phone" : /ipad|tablet/i.test(name) ? "tablet" : "screen");

/** A screen as a row names it: the server's own name for it, or for one it could not tell, what it is here. */
const rowName = (name) => (kindOf(name) === "screen" && !/^(Mac|Windows computer)$/.test(name) ? "Another screen" : name);

/**
 * How the button says it stands.
 *
 * @param {object} state
 * @param {boolean} state.on whether the board may be opened on a phone or a tablet now
 * @param {{name: string, online: boolean}[]} state.devices who was let in, and whether each shows the board now
 * @returns {{words: string, tone: ""|"tint", name: string}} its words, the tinted fill of a state that is on,
 *   and what it is called for whoever cannot see it
 */
export function controlWords({ on, devices }) {
  if (!on) return { words: "Show on your phone", tone: "", name: "Show the board on a phone or a tablet" };
  const showing = devices.filter((device) => device.online);
  // A phone that was let in can read the board and the code whether or not it shows them now: the page waits
  // for one only while none is in.
  if (showing.length === 0 && devices.length > 0) return { words: "Let in, not showing now", tone: "tint", name: "Let in, not showing now. Who is let in, and the way to stop" };
  const kind = showing.length === 1 ? kindOf(showing[0].name) : "";
  const words = showing.length === 0 ? "Waiting for your phone…" : showing.length > 1 ? `On ${showing.length} other screens` : kind === "screen" ? "On another screen" : `On your ${kind}`;
  return { words, tone: "tint", name: `${words}. Who is shown the board, and the way to stop` };
}

/**
 * Where the button stands: at the end of the page's bar where the bar is drawn in a window with both columns,
 * and at the end of the board's head everywhere else. A wide window's bar gives its row to the board in a call
 * when the window is short.
 *
 * @param {{wide: boolean, short: boolean, calling: boolean}} window whether it has both columns, whether it
 *   is short, and whether a call is on or on its way
 * @returns {"bar"|"head"}
 */
export const homeOf = ({ wide, short, calling }) => (wide && !(calling && short) ? "bar" : "head");

/**
 * What the sheet is called, by its face and by who shows the board now, as the button counts them: a phone
 * that was let in and shows it no more is in the list, and not in the name.
 *
 * @param {"ask"|"code"|"who"} face
 * @param {{name: string, online: boolean}[]} devices who was let in
 * @returns {string}
 */
export function titleOf(face, devices) {
  const showing = devices.filter((device) => device.online);
  if (face !== "who" || showing.length === 0) return "The board on your phone";
  if (showing.length > 1) return `The board is on ${showing.length} other screens`;
  const kind = kindOf(showing[0].name);
  return `The board is on ${kind === "screen" ? "another screen" : `your ${kind}`}`;
}

/** Six digits as they are read out and typed: in two threes. */
const spaced = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** The mark of a phone: an outline with its home line, drawn, with no word to read. */
function phoneMark() {
  const mark = drawn("svg", { class: "hands-mark", viewBox: "0 0 24 24", "aria-hidden": "true" });
  mark.append(drawn("rect", { x: 7, y: 3, width: 10, height: 18, rx: 2.5 }), drawn("path", { d: "M10.5 18h3" }));
  return mark;
}

/**
 * The code to scan, drawn as one path on its light ground with the quiet margin the standard asks for. It is
 * dark on light in both schemes: a camera reads the light ground.
 *
 * @param {string} link what the code says
 * @returns {SVGElement|null} `null` for a link too long for a code
 */
function codeOf(link) {
  const code = qrOf(link);
  if (!code) return null;
  const { d, box } = pathOf(code, QUIET);
  const picture = drawn("svg", { class: "hands-code", viewBox: `0 0 ${box} ${box}`, role: "img", "aria-label": "A code to scan with a phone's camera", "shape-rendering": "crispEdges" });
  picture.append(drawn("rect", { width: box, height: box, fill: "#fff" }), drawn("path", { d, fill: "#000" }));
  return picture;
}

/**
 * @param {object} options
 * @param {HTMLElement} options.host the board: the sheet lies over it, and it says on itself when the button
 *   stands in its head (`data-hands`)
 * @param {HTMLElement} options.head the board's head
 * @param {HTMLElement} options.bar the page's bar
 * @param {() => string} options.personaName
 * @param {(how?: {address?: string}) => Promise<Answer>} options.onShow the person asked for the code: the
 *   showing begins, on another of this computer's addresses when they chose one
 * @param {() => Promise<Answer>} options.onAnother they asked for a new code: for the next phone, or in place
 *   of one that ran out
 * @param {() => unknown} options.onWithdraw the sheet was shut over a code that stands, with someone in
 * @param {(device: string) => Promise<Answer>} options.onRemove they put a phone or a tablet out, by its id
 * @param {() => unknown} options.onStop they stopped showing the board
 * @param {{matchMedia: (query: string) => {matches: boolean, addEventListener?: Function}}} [options.page] the
 *   window, which says how it is arranged
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{control: HTMLElement, offer: (on: boolean) => void, set: (told: Told|null) => void,
 *   joined: (device: Device) => void, wrong: (left: number) => void, over: (why: Why) => void,
 *   hearing: (hears: boolean) => void, setLive: (on: boolean, joining?: boolean) => void,
 *   face: () => "ask"|"code"|"who"|null, close: () => void}}
 *   `offer` says whether this page may show its board: the button is drawn only where it may. `set` is told
 *   the showing as the server last told it, `null` with none. `joined` says a phone or a tablet was let in,
 *   `wrong` that a wrong code was tried and how many tries the code has left, `over` why a showing ended.
 *   `hearing` says whether the page hears of the showing: while it does not, the sheet says that it cannot
 *   tell who shows the board. `setLive` says whether a call is on or on its way, which is when a short
 *   window's bar is not drawn. `face` is the face that is up, `null` while the sheet is shut; `close` shuts it
 */
export function createHands({
  host,
  head,
  bar,
  personaName,
  onShow,
  onAnother,
  onWithdraw,
  onRemove,
  onStop,
  page = globalThis,
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
}) {
  /** @type {Told|null} */
  let told = null;
  /** Which face the sheet shows; `null` while it is shut. */
  let face = null;
  /** Whether the server is being asked for something the sheet waits on. */
  let asking = false;
  /**
   * Why the last try was refused, and why the last showing ended when nobody here stopped it: each a sentence,
   * or empty. The second stands on the first face until that face has been shut once, or a showing begins.
   */
  let problem = "";
  let ended = "";
  /** How many tries the code that stands has left after a wrong one; `null` while none was tried. */
  let left = null;
  /** Whether the code that was up is good no more with nobody let in by it, and the timer that says so. */
  let spent = false;
  let spending = 0;
  /** Whether the code has waited long enough for the sheet to say what to check, and the timer that says so. */
  let late = false;
  let waiting = 0;
  /** Whether the sheet is being shut by a press on Stop showing, which ends the showing itself. */
  let stopping = false;
  let calling = false;
  /** Whether the page hears of the showing no more: what it was last told of who shows the board may be so no longer. */
  let deaf = false;

  const devices = () => told?.devices ?? [];
  /** Whether as many as can be let in show the board now: one that shows it no more gives its place to the next. */
  const full = () => devices().filter((device) => device.online).length >= MOST;

  // ───────────── the button ─────────────

  const control = make("button", "btn text small hands-control");
  control.type = "button";
  control.id = "hands";
  control.hidden = true;
  control.setAttribute("aria-haspopup", "dialog");
  control.setAttribute("aria-expanded", "false");
  const words = make("span", "hands-words");
  control.append(phoneMark(), words);

  const [wide, short] = [page.matchMedia(WIDE), page.matchMedia(SHORT)];
  /** Put the button where the window's arrangement has a place for it, and say on the board when that is its head. */
  function stand() {
    const home = homeOf({ wide: wide.matches, short: short.matches, calling });
    const offered = !control.hidden;
    if (home === "bar") {
      if (control.parentElement !== bar) bar.append(control);
      control.removeAttribute("title");
    } else {
      // The way to the notebook, where the head holds it, stays at the head's end.
      const last = head.querySelector(".to-notebook");
      if (control.parentElement !== head) {
        if (last) last.before(control);
        else head.append(control);
      }
      control.setAttribute("title", words.textContent);
    }
    if (home === "head" && offered) host.dataset.hands = "head";
    else delete host.dataset.hands;
  }
  for (const query of [wide, short]) query.addEventListener?.("change", stand);

  // ───────────── the sheet ─────────────

  const title = make("h3", "opener-title hands-title");
  title.id = "hands-title";
  const shut = make("button", "btn text small opener-close", "Close");
  shut.type = "button";
  const sheetHead = make("div", "opener-head");
  sheetHead.append(title, shut);
  const body = make("div", "hands-body");
  const sheet = make("div", "plate opener-sheet hands-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-labelledby", title.id);
  sheet.tabIndex = -1;
  sheet.append(sheetHead, body);
  const layer = make("div", "glass opener hands");
  layer.hidden = true;
  layer.append(sheet);
  host.append(layer);

  const over = createSheet({
    host,
    layer,
    sheet,
    onClose() {
      const was = face;
      face = null;
      clearTimeout(waiting);
      clearTimeout(spending);
      problem = "";
      // Why the last showing ended has been read where it stood.
      if (was === "ask") ended = "";
      // A code nobody is looking at lets nobody in: it is thrown away, and with nobody in the showing ends.
      if (was === "code" && told && !stopping) {
        if (devices().length === 0) onStop();
        else if (told.code) onWithdraw();
      }
      drawControl();
    },
  });

  /** Stop showing the board: the sheet has nothing more to say, and shuts. */
  function stop() {
    stopping = true;
    over.close();
    stopping = false;
    onStop();
  }

  /** A button of the sheet's body. `key` names it from one drawing to the next, so the keyboard keeps its place. */
  const button = (className, text, onPress, key = text) => {
    const node = make("button", className, text);
    node.type = "button";
    node.dataset.key = key;
    node.addEventListener("click", onPress);
    return node;
  };

  /** A sentence in the caution's ink, said at once: why something asked for here did not come about. */
  function alertOf(text) {
    const line = make("p", "hands-problem", text);
    line.setAttribute("role", "alert");
    return line;
  }

  /** Ask the server for something the sheet waits on; a second press waits for the first. */
  async function ask(what) {
    if (asking) return null;
    asking = true;
    problem = "";
    draw();
    const answer = await what();
    asking = false;
    return answer;
  }

  /** The first face: what it is, what a phone let in may read, and the one press that begins. */
  function drawAsk() {
    const name = personaName();
    const lead = make("p", "hands-lead", `Read along on a phone or a tablet while you talk with ${name} here. It shows this board, follows ${name} from stop to stop, and lets you look around on your own.`);
    const points = make("ul", "hands-points");
    for (const text of [
      `The call, the microphone and ${name}'s picture stay on this screen.`,
      "The phone has to be on the same Wi-Fi as this computer. What it reads crosses that network as it is, so show the board on a network you trust.",
      "Until you stop, a phone you let in can read this board and this project's code, and nothing else on this computer.",
    ]) points.append(make("li", "", text));
    const go = button("btn hands-go", "Show the code", async () => {
      const answer = await ask(() => onShow());
      if (!answer) return;
      if (answer.ok) ended = "";
      else problem = showProblem(answer);
      // The showing that began is told to the sheet before this: the code is the face to show. A sheet that
      // was shut meanwhile shows no code, and a code nobody sees lets nobody in.
      if (over.shown()) show(answer.ok ? "code" : "ask");
      else if (answer.ok) onStop();
    });
    go.setAttribute("aria-disabled", String(asking));
    const fine = make("p", "fine hands-fine", "Your computer may ask whether to let this app take connections from your network. Allow it.");
    const foot = make("div", "hands-foot");
    foot.append(go, fine);
    body.replaceChildren(...(ended ? [bannerOf(ended)] : []), lead, points, foot, ...(problem ? [alertOf(problem)] : []));
  }

  /** A caution over the face: why the last showing ended. */
  function bannerOf(text) {
    const banner = make("div", "banner caution hands-ended");
    const mark = make("span", "banner-mark", "▲");
    mark.setAttribute("aria-hidden", "true");
    banner.append(mark, make("p", "", text));
    return banner;
  }

  /** The second face: the code to scan beside the address and the digits to type, and that the page waits. */
  function drawCode() {
    const { link, code, address, away, others = [] } = told;
    const how = make("div", "hands-how");
    const end = button("btn quiet hands-stop", "Stop showing", stop);
    if (!code) {
      // No code stands: it ran out or was used up by wrong tries, or whoever was in was put out.
      const again = button("btn hands-go", "Show a new code", renew);
      again.setAttribute("aria-disabled", String(asking));
      const [step, fine] = spent ? ["That code ran out.", "A code is good for five minutes, and for five tries."] : ["No phone is in now.", "Show a new code to let one in, or stop showing the board."];
      how.append(make("p", "hands-step", step), make("p", "fine", fine), again, ...(problem ? [alertOf(problem)] : []), end);
      body.replaceChildren(how);
      return;
    }
    const picture = link ? codeOf(link) : null;
    const plate = make("div", "hands-plate");
    if (picture) plate.append(picture);
    const wait = make("p", "hands-waiting");
    const dot = make("span", "dot on breathes");
    dot.setAttribute("aria-hidden", "true");
    wait.append(dot, make("span", "", devices().length > 0 ? "Waiting for the next phone or tablet…" : "Waiting for your phone…"));
    const notes = [];
    if (left !== null) notes.push(alertOf(`A wrong code was typed. This one has ${left} ${left === 1 ? "try" : "tries"} left.`));
    if (away) notes.push(make("p", "fine hands-note", "This computer's traffic goes through a VPN, which can keep a phone on your Wi-Fi from reaching it. If the phone can't open the address, pause the VPN or allow local network access in it."));
    if (late && !told.reached) {
      notes.push(make("p", "fine hands-note", "Nothing has reached this computer yet. Check that the phone is on the same Wi-Fi, that this computer's firewall lets this app take connections, and that the network lets what is on it reach each other: a guest network often does not, and your phone's hotspot does."));
      // Another of this computer's addresses may be the one the phone can reach.
      for (const other of others) notes.push(button("btn text small hands-other", `Try this computer's other address, ${other}`, () => another(other), `other:${other}`));
    } else if (late && devices().length === 0) {
      // The address has been opened from the network: what is left is the code, on the phone.
      notes.push(make("p", "fine hands-note", "A phone has opened this address. Type the code there, then press Open the board."));
    }
    how.append(
      make("p", "hands-step", picture ? "Point your phone's camera at the code, then press Open the board on the phone." : "Open the board from your phone's browser."),
      make("p", "label hands-or", picture ? "Or type this in its browser" : "Type this in its browser"),
      make("p", "hands-address mono", address),
      make("p", "label hands-or", "Then this code"),
      make("p", "hands-digits mono", spaced(code)),
      wait,
      ...notes,
      ...(problem ? [alertOf(problem)] : []),
      end,
    );
    body.replaceChildren(...(picture ? [plate] : []), how);
  }

  /** The third face: who is in, the way to put one out, to let another in, and to stop. */
  function drawWho() {
    const list = make("ul", "group hands-list");
    for (const device of devices()) {
      const row = make("li", "cell hands-row");
      const said = make("span", "hands-row-words");
      const since = new Date(device.since).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      // When each was let in tells two of one kind apart.
      const note = deaf ? `Let in at ${since}` : device.online ? `Showing the board since ${since}` : `Not showing it now. Let in at ${since}`;
      said.append(make("span", "hands-row-name", rowName(device.name)), make("span", "hands-row-note", note));
      const out = button(
        "btn text small hands-remove",
        "Remove",
        async () => {
          const answer = await ask(() => onRemove(device.id));
          if (answer && !answer.ok) problem = showProblem(answer);
          if (over.shown() && told) show(devices().length > 0 ? "who" : "code");
        },
        `remove:${device.id}`,
      );
      out.setAttribute("aria-label", `Remove ${rowName(device.name)}`);
      row.append(phoneMark(), said, out);
      list.append(row);
    }
    const more = button("btn text hands-more", "Add another phone or tablet", renew);
    more.setAttribute("aria-disabled", String(full() || asking));
    const foot = make("div", "hands-foot");
    foot.append(more, button("btn quiet hands-stop", "Stop showing", stop));
    const words = full()
      ? "As many as can be let in are in. Remove one to let in another."
      : devices().length >= MOST
        ? "The next one let in takes the place of the one that has not shown the board for longest."
        : "What you point at there goes with your next question here.";
    // The page has lost touch with its server: who shows the board now is more than it can say.
    const lost = deaf ? [bannerOf("This page can't reach its server, so it can't tell who is showing the board now. Check that the server is still running.")] : [];
    body.replaceChildren(...lost, list, make("p", "fine hands-fine", words), foot, ...(problem ? [alertOf(problem)] : []));
  }

  /** A new code: for the next phone or tablet, or in place of one that ran out. */
  async function renew() {
    if (full()) return;
    const answer = await ask(() => onAnother());
    if (!answer) return;
    if (!answer.ok) problem = showProblem(answer);
    if (over.shown() && told) show(answer.ok ? "code" : face);
    // A sheet that was shut meanwhile shows no code: the one that was made is thrown away.
    else if (answer.ok && told?.code) onWithdraw();
  }

  /** Show the board from another of this computer's addresses: the showing that is on ends, and one begins there. */
  async function another(address) {
    const answer = await ask(async () => {
      await onStop();
      return onShow({ address });
    });
    if (!answer) return;
    if (!answer.ok) problem = showProblem(answer);
    if (over.shown()) show(answer.ok ? "code" : "ask");
    else if (answer.ok) onStop();
  }

  function drawControl() {
    const said = controlWords({ on: told !== null, devices: devices() });
    put(words, said.words);
    if (said.tone) control.dataset.tone = said.tone;
    else delete control.dataset.tone;
    control.setAttribute("aria-label", said.name);
    stand();
  }

  /**
   * Draw the face that is up, and the button. A button the keyboard was on keeps it where the face that is
   * drawn has that button still; where it has not, the sheet takes the keyboard.
   */
  function draw() {
    drawControl();
    if (face === null) return;
    const held = body.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    // While the page hears nothing of the showing, the sheet's name says of nobody that it shows the board.
    put(title, titleOf(face, deaf ? [] : devices()));
    sheet.dataset.face = face;
    sheet.setAttribute("aria-busy", String(asking));
    if (face === "ask") drawAsk();
    else if (face === "code") drawCode();
    else drawWho();
    if (held === undefined) return;
    const again = [...body.querySelectorAll("button")].find((one) => one.dataset.key === held && one.getAttribute("aria-disabled") !== "true");
    (again ?? sheet).focus({ preventScroll: true });
  }

  /** Bring a face up, opening the sheet for it when it is shut. */
  function show(next) {
    const was = face;
    face = next;
    if (next !== "code" || was !== "code") {
      clearTimeout(waiting);
      late = false;
      if (next === "code") {
        waiting = setTimeout(() => {
          late = true;
          if (face === "code") draw();
        }, HELP_MS);
      }
    }
    if (next !== "code") {
      clearTimeout(spending);
      spent = false;
    }
    if (!over.shown()) over.show(control);
    draw();
  }

  control.addEventListener("click", () => {
    if (over.shown()) return over.close();
    show(told === null ? "ask" : devices().length > 0 ? "who" : "code");
  });
  shut.addEventListener("click", () => over.close());
  drawControl();

  return {
    control,
    offer(on) {
      control.hidden = !on;
      if (!on) over.close();
      stand();
    },
    set(next) {
      const was = told;
      told = next;
      // A code that is new has all its tries, and is good.
      if (told?.code && told.code !== was?.code) {
        left = null;
        spent = false;
        clearTimeout(spending);
      }
      // A showing that is on no more leaves the sheet nothing to show but the asking; and with the last
      // phone put out there is nobody to list.
      const wanted = face === null ? null : told === null ? "ask" : face === "who" && devices().length === 0 ? "code" : face;
      if (wanted !== face) return show(wanted);
      // The code that was up is good no more. A phone it let in is told of a moment later, and shuts the
      // sheet: only a code that let nobody in is said to have run out.
      if (face === "code" && was?.code && told && !told.code && !spent) {
        clearTimeout(spending);
        spending = setTimeout(() => {
          spent = true;
          if (face === "code" && told && !told.code) draw();
        }, SPENT_MS);
        return drawControl();
      }
      draw();
    },
    joined() {
      // A phone was let in while its code was up: the sheet has done its work, and gives the board back.
      if (face === "code") over.close();
    },
    wrong(tries) {
      left = Number.isInteger(tries) ? Math.max(0, tries) : null;
      if (face === "code") draw();
    },
    over(why) {
      ended = showingOver(why);
      if (face !== null) show("ask");
    },
    hearing(hears) {
      deaf = !hears;
      draw();
    },
    setLive(on, joining = false) {
      calling = Boolean(on) || Boolean(joining);
      stand();
    },
    face: () => face,
    close: () => over.close(),
  };
}
