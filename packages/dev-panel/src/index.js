/**
 * A developer panel for any Nuance app: what the runtime sent, as it arrives.
 *
 * It exists because a session can go wrong in ways the page cannot show you.
 * Bursts of tool calls, a draft full of tags, a turn that ended because it was
 * interrupted — all of that is in the event stream and none of it is on screen.
 *
 * It knows nothing about any particular app. It takes a conversation, listens
 * to the SDK, and draws what it hears.
 *
 *   import { openDevPanelIfAsked } from "@nuance-app-library/dev-panel";
 *   openDevPanelIfAsked(conversation);     // opens on ?dev=1
 */
import { createRecorder } from "./record.js";
import { createReporter } from "./report.js";
import { devPanelStyles } from "./styles.js";

/** How far the panel sits off the bottom edge, matching the stylesheet. */
const BOTTOM_GAP = 10;

/** The strip kept clear while the panel is open, so its tab bar is reachable. */
const TAB_STRIP = 38;

const TABS = [
  ["transcript", "Transcript"],
  ["calls", "Tool calls"],
  ["runtime", "Runtime"],
];

const text = (tag, className, content) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
};

/**
 * A time in the left-hand column, or a dash where there is none.
 *
 * Not every row has a time, and a panel that throws while drawing is worse
 * than a panel with a gap in it: the Transcript tab is the one that opens,
 * and it redraws on every event.
 *
 * Exported so it can be used without a DOM.
 */
export const seconds = (value) => (Number.isFinite(value) ? `${value.toFixed(1)}s` : "—");

/**
 * Where recorded entries go, if anywhere.
 *
 * The batching lives in `report.js`, which an app can also use on its own.
 * There is one copy of it, so one event is mirrored to the log once.
 */
function toMirror(serverLog, redactText, how = {}) {
  if (typeof serverLog === "function") return serverLog;
  if (!serverLog) return null;
  // The reporter redacts too. Belt and braces on purpose: what reaches it from
  // here is already clean, but an app that passes its own reporter in as a
  // function has no such promise, and this is the sink that leaves the machine.
  const report = createReporter({
    url: typeof serverLog === "string" ? serverLog : "/debug",
    redactText,
    ...how,
  });
  return (entry) => report(entry.kind, entry);
}

/** Short enough to read in a row, long enough to recognise. */
function brief(value, limit = 160) {
  const said = typeof value === "string" ? value : JSON.stringify(value);
  if (said === undefined) return "";
  return said.length > limit ? `${said.slice(0, limit)}…` : said;
}

/**
 * Put the panel on the page.
 *
 * @param {object} conversation the SDK conversation.
 * @param {object} [options]
 * @param {Element} [options.container] where to put it; defaults to the body.
 * @param {((entry: object) => void)|true|string} [options.serverLog] where to
 *   mirror what it records. A function if the app already has a reporter;
 *   `true` to post to `/debug`; a path to post somewhere else. The matching
 *   route in `@nuance-app-library/token-server` drops everything unless the
 *   server was started with `DEBUG=1`, so leaving this on costs nothing.
 * @param {boolean} [options.redactText] **for an app whose words are private.**
 *   Off by default. On, every transcript line, every draft, her label for a
 *   call and every free-text argument is drawn, queued and posted as
 *   `[private text]`; kinds, tool names, ids, numbers, timings, enum arguments
 *   and what the app answered with stay, so a run can still be read. Switch it
 *   on for anything a stranger should not be able to read over a developer's
 *   shoulder, and set `redactText` on the server's `/debug` route as well —
 *   that route takes a POST from anything and does not trust the page.
 * @param {string[]} [options.redactWords] argument fields of this app's own
 *   that hold a person's words, for the one-word answer the rule cannot tell
 *   from an enum value. See `redact.js`.
 * @param {boolean} [options.redactResults] take the words out of what the app
 *   sent back as well, for an app that quotes the person in a result.
 * @returns {{close: () => void}}
 */
export function mountDevPanel(
  conversation,
  { container, serverLog, redactText = false, redactWords = [], redactResults = false } = {},
) {
  const recorder = createRecorder({ redactText, redactWords, redactResults });
  const mirror = toMirror(serverLog, redactText, { redactWords, redactResults });
  const host = container ?? document.body;

  if (!document.querySelector("#dev-panel-styles")) {
    const style = text("style", null, devPanelStyles);
    style.id = "dev-panel-styles";
    document.head.append(style);
  }

  const root = text("aside", "devp");
  root.id = "dev-panel";
  // **Out of the picture, still on duty.** Every app here has a driver that
  // photographs it, and a `position: fixed` panel at `z-index: 9999` is in
  // every one of those pictures. `?dev=1&shots=1` — or `hideForShots()` — makes
  // it invisible while it keeps recording. `visibility`, never `display`,
  // because a panel removed from layout stops being measurable and the driver
  // reads its contents.
  if (new URLSearchParams(globalThis.location?.search ?? "").get("shots") === "1") {
    root.dataset.shots = "hide";
  }

  const head = text("div", "devp-head");
  head.append(text("span", "devp-title", "Developer"));
  const counts = text("span", "devp-counts", "");
  const collapse = text("button", "devp-mini", "+");
  collapse.type = "button";
  head.append(counts, collapse);

  const tabs = text("div", "devp-tabs");
  const body = text("div", "devp-body");
  let active = "transcript";
  const buttons = new Map();
  for (const [key, label] of TABS) {
    const button = text("button", "devp-tab", label);
    button.type = "button";
    button.addEventListener("click", () => {
      active = key;
      for (const [other, element] of buttons) element.classList.toggle("is-on", other === key);
      draw();
    });
    buttons.set(key, button);
    tabs.append(button);
  }
  buttons.get(active).classList.add("is-on");

  const filter = text("input", "devp-filter");
  filter.placeholder = "filter by kind";
  filter.addEventListener("input", () => draw());

  /**
   * Tell the page how much room the tab needs along the bottom.
   *
   * An overlay cannot cover nothing by being small: at a narrower window the
   * corner it sits in belongs to the map and the licence strip. So the panel
   * publishes its shut height as `--dev-panel-tab` and a page that cares
   * leaves that strip free. A page that ignores it loses nothing.
   */
  const reserve = () => {
    const height = root.classList.contains("is-shut")
      ? Math.round(root.getBoundingClientRect().height) + BOTTOM_GAP
      : TAB_STRIP;
    document.documentElement.style.setProperty("--dev-panel-tab", `${height}px`);
  };

  const shut = (yes) => {
    root.classList.toggle("is-shut", yes);
    collapse.textContent = yes ? "+" : "–";
    reserve();
  };
  collapse.addEventListener("click", () => shut(!root.classList.contains("is-shut")));
  // Shut, the whole bar is the tab. The button is inside it, so a click that
  // reached the button has already been dealt with.
  head.addEventListener("click", (event) => {
    if (event.target !== collapse && root.classList.contains("is-shut")) shut(false);
  });

  root.append(head, tabs, filter, body);
  host.append(root);
  // It opens shut. A developer panel that covers the page the moment it loads
  // is a panel that gets closed and never opened again.
  shut(true);

  function drawTranscript() {
    for (const line of recorder.lines()) {
      const row = text("div", "devp-row");
      row.append(text("span", "devp-at", seconds(line.at)));
      row.append(text("span", `devp-who devp-${line.role}`, line.who));
      row.append(text("span", "devp-what", line.text));
      body.append(row);
    }
  }

  function drawCalls() {
    for (const call of recorder.calls()) {
      const row = text("div", `devp-row${call.open ? " is-open" : ""}`);
      row.append(text("span", "devp-at", seconds(call.at)));
      row.append(text("span", "devp-name", call.name));
      const what = text("span", "devp-what");
      // The label is her own words for what she asked for.
      if (call.label) what.append(text("span", "devp-label", call.label));
      what.append(text("span", "devp-args", brief(call.arguments)));
      for (const answer of call.results) {
        what.append(
          text(
            "span",
            `devp-result${answer.isError ? " is-error" : ""}`,
            `→ ${answer.final ? "final" : "partial"} ${brief(answer.output, 90)}`,
          ),
        );
      }
      if (call.open) what.append(text("span", "devp-open", "— still open"));

      // How long each step took. A step that never happened shows as a dash
      // rather than a zero, because "we never saw it" is not "it was instant".
      const ms = (value) => (value === null ? "—" : `${value}ms`);
      what.append(
        text(
          "span",
          "devp-timing",
          `tag→call ${ms(call.gaps.tagToCall)} · call→drawn ${ms(call.gaps.callToDrawn)} · ` +
            `drawn→answered ${ms(call.gaps.drawnToAnswered)} · answered→spoke ${ms(call.gaps.answeredToSpoke)}`,
        ),
      );
      row.append(what);
      body.append(row);
    }
  }

  function drawRuntime() {
    const wanted = filter.value.trim().toLowerCase();
    const drafts = recorder.drafts();
    if (drafts.length > 0 && (!wanted || "delta".includes(wanted))) {
      body.append(text("div", "devp-section", "Drafts, joined per request"));
      for (const draft of drafts) {
        const row = text("div", "devp-row");
        row.append(text("span", "devp-at", seconds(draft.at)));
        row.append(text("span", "devp-name", draft.requestId.slice(0, 8)));
        row.append(text("span", "devp-what devp-draft", draft.text || "(empty)"));
        body.append(row);
      }
      body.append(text("div", "devp-section", "Events"));
    }
    for (const row of recorder.raw()) {
      if (wanted && !String(row.kind ?? "").toLowerCase().includes(wanted)) continue;
      const line = text("div", "devp-row");
      line.append(text("span", "devp-at", seconds(row.at)));
      line.append(text("span", "devp-name", row.kind ?? "?"));
      line.append(text("span", "devp-what", brief(row.payload)));
      body.append(line);
    }
  }

  let queued = false;
  function draw() {
    queued = false;
    const counted = recorder.counts();
    counts.textContent = `${counted.calls} calls · ${counted.answered} answered · ${counted.open} open · ${counted.events} events`;
    filter.hidden = active !== "runtime";
    body.replaceChildren();
    if (active === "transcript") drawTranscript();
    else if (active === "calls") drawCalls();
    else drawRuntime();
    body.scrollTop = body.scrollHeight;
  }

  /** Redraw at most once a frame: a burst is hundreds of events in a second. */
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  const unsubscribe = conversation.onEvent?.((incoming) => {
    const entry = recorder.event(incoming);
    if (entry) mirror?.(entry);
    schedule();
  });

  // Results are sent by the app, so nothing emits them. Wrap the method rather
  // than ask the app to tell us, so this works in any app unchanged.
  const originalSend = conversation.sendToolResult?.bind(conversation);
  if (originalSend) {
    conversation.sendToolResult = (callId, output, options) => {
      const entry = recorder.result(callId, output, options ?? {});
      mirror?.(entry);
      schedule();
      return originalSend(callId, output, options);
    };
  }

  draw();

  return {
    close() {
      document.documentElement.style.removeProperty("--dev-panel-tab");
      unsubscribe?.();
      if (originalSend) conversation.sendToolResult = originalSend;
      root.remove();
    },
    /** For a test or a report: everything it has recorded. */
    recorder,
  };
}

/**
 * Take the panel out of a screenshot, or put it back.
 *
 * It goes on recording either way: this is about what is in frame, not about
 * turning anything off. A driver calls it around the shutter; `?dev=1&shots=1`
 * does the same thing for a whole run.
 *
 * @param {boolean} [hide] true to hide it, false to show it again
 */
export function hideForShots(hide = true) {
  const panel = globalThis.document?.querySelector("#dev-panel");
  if (!panel) return false;
  if (hide) panel.dataset.shots = "hide";
  else delete panel.dataset.shots;
  return true;
}

/** Open the panel when the page was asked for with `?dev=1`. */
export function openDevPanelIfAsked(conversation, options = {}) {
  const asked = new URLSearchParams(globalThis.location?.search ?? "").get("dev") === "1";
  return asked ? mountDevPanel(conversation, options) : null;
}

export { createRecorder } from "./record.js";
export { PRIVATE, redactEntry, readsAsCode } from "./redact.js";
