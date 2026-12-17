/**
 * Her panel and the dock: what the page shows of the call, and the call's
 * controls. It draws what a session says is showing, and hands the dock's
 * presses back. It decides nothing about the call.
 */

/** @typedef {import("../session/contract.js").Showing} Showing */
/** @typedef {import("../session/contract.js").CallState} CallState */

/** The line under her name in each state of a call, unless the session gives one. */
const LINES = Object.freeze({
  idle: (name) => `Press Start to talk to ${name}.`,
  connecting: () => "Getting ready. If your browser asks, allow the microphone.",
  live: () => "",
  ended: () => "Call ended.",
  problem: () => "Couldn't start. Try again.",
});

/** What the call's button says, and what a driver reads from it (`packages/live-driver`): idle, connecting, live. */
const BUTTONS = Object.freeze({
  idle: { label: "Start", drive: "idle" },
  connecting: { label: "Cancel", drive: "connecting" },
  live: { label: "End", drive: "live" },
  ended: { label: "Talk again", drive: "idle" },
  problem: { label: "Try again", drive: "idle" },
});

/** A line under her name longer than this may not fit its two rows on a narrow panel. */
const LONG = 60;

/** For this long after the button changes from starting to ending or back, a press is ignored: it was aimed at what the button said before. */
const SETTLE_MS = 500;

/** A letter of a script written right to left: Hebrew, Arabic and their neighbours, and their presentation forms. */
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/** Whether most of a remark's letters are written right to left. */
function leftward(text) {
  const letters = text.match(/\p{L}/gu) || [];
  return letters.filter((letter) => RTL_LETTER.test(letter)).length * 2 > letters.length;
}

/** Writes text only when it differs, so a line that is read aloud is not read again for the same words. */
function put(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * @typedef {object} Panel
 * @property {(showing: Showing) => void} show draws what changed
 * @property {(line: string) => void} doing what she is doing on the canvas, shown under her name while the call is live
 * @property {() => CallState} state
 */

/**
 * @param {object} parts
 * @param {string} parts.name her name
 * @param {Document} [parts.document]
 * @param {() => void} parts.onStart a press with no call running
 * @param {() => void} parts.onEnd a press while a call is starting or running
 * @param {(text: string) => void} parts.onSay the person sent typed words
 * @returns {Panel}
 */
export function createPanel({ name, document: doc = document, onStart, onEnd, onSay }) {
  const find = (id) => doc.getElementById(id);
  const persona = find("persona");
  const status = find("status");
  const captions = find("captions");
  const heard = find("heard");
  const heardWords = find("heard-words");
  const toggle = find("toggle");
  const form = find("say");
  const words = find("say-text");
  const send = find("say-send");
  const video = find("video");

  /** @type {CallState} */
  let state = "idle";
  /** What the session says of the call, what is wrong with it, and what she is doing on the canvas. */
  let line = "";
  let problem = "";
  let doing = "";
  let settledAt = 0;

  function draw() {
    const button = BUTTONS[state];
    doc.body.dataset.call = state;
    put(toggle, button.label);
    toggle.dataset.state = button.drive;
    toggle.setAttribute("aria-busy", String(button.drive === "connecting"));
    const live = state === "live";
    words.disabled = !live;
    send.disabled = !live || !words.value.trim();
    // What is wrong comes first. Then, in a call, what she is doing on the canvas, or what the session says of
    // the call; out of one, what the person can do.
    const said = problem || (live ? doing || line : line || LINES[state](name));
    put(status, said);
    // The line is cut after two rows on a narrow panel: the whole of a long one can still be read.
    const whole = said.length > LONG ? said : "";
    if (status.title !== whole) status.title = whole;
    if (!live) persona.removeAttribute("data-speaking");
  }

  toggle.addEventListener("click", () => {
    const now = Date.now();
    if (now - settledAt < SETTLE_MS) return;
    (BUTTONS[state].drive === "idle" ? onStart : onEnd)();
  });
  // Enter held down is one press: its repeats are not more of them. Space presses once, on its release, and
  // any other key held here is the page's: Tab moves on.
  toggle.addEventListener("keydown", (event) => {
    if (event.repeat && event.key === "Enter") event.preventDefault();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = words.value.trim();
    if (!text || state !== "live") return;
    words.value = "";
    send.disabled = true;
    onSay(text);
  });
  words.addEventListener("input", () => {
    send.disabled = state !== "live" || !words.value.trim();
  });

  // Her picture is her still until frames of her video are playing.
  video.addEventListener("playing", () => persona.toggleAttribute("data-playing", state === "live"));

  draw();

  return {
    show(showing) {
      if (showing.state !== undefined && showing.state !== state) {
        const wasIdle = BUTTONS[state].drive === "idle";
        state = showing.state;
        if (wasIdle !== (BUTTONS[state].drive === "idle")) settledAt = Date.now();
        line = "";
        problem = "";
        if (state !== "live") {
          doing = "";
          persona.removeAttribute("data-playing");
        }
        if (state === "connecting" || state === "idle") {
          captions.textContent = "";
          heard.hidden = true;
        }
      }
      if (showing.status !== undefined) line = showing.status;
      if (showing.problem !== undefined) problem = showing.problem;
      if (showing.caption !== undefined) captions.textContent = showing.caption;
      if (showing.heard !== undefined) {
        heardWords.textContent = showing.heard;
        heard.hidden = !showing.heard;
        // The row is cut at the end a remark starts from, which is its right when it is written right to left.
        heard.toggleAttribute("data-rtl", leftward(showing.heard));
      }
      if (showing.speaking !== undefined) persona.toggleAttribute("data-speaking", showing.speaking && state === "live");
      draw();
    },
    doing(text) {
      if (text === doing) return;
      doing = text;
      draw();
    },
    state: () => state,
  };
}
