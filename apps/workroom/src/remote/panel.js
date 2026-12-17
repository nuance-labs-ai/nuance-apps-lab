/**
 * The big screen's panel for the remote canvas: a code to scan, the address it stands for, how many devices
 * are watching, what of the canvas cannot be shared, and the way to stop. The DOM half; the room's host is
 * `host.js`.
 */

import "./panel.css";
import { createRemoteHost } from "./host.js";
import { scanPath } from "./scan.js";

const SVG = "http://www.w3.org/2000/svg";

/**
 * @param {object} parts
 * @param {HTMLElement} parts.root where the panel is drawn
 * @param {HTMLElement} parts.toggle the button that opens it: it carries a light while the canvas is shared
 * @param {Pick<import("../desk/contract.js").Desk, "on" | "front" | "drawn">} parts.desk
 * @param {readonly string[]} parts.ids the instruments, in tab order
 * @param {() => {work: string, says: string, calling: boolean}} parts.page
 * @param {(instrument: string, op: {op: string}, fits: (drawn: string) => boolean) => {ok: boolean, why?: string}} parts.hand
 *   makes a device's change on the canvas as a change by the person's hand, unless it leaves the instrument
 *   drawn as `fits` will not have it
 * @param {(kind: "key" | "pointer") => void} [parts.work] a hand is at work on a device, before it has changed anything
 * @param {{get: () => boolean, set: (on: boolean) => void}} parts.edit whether devices may change the canvas, as the
 *   person last chose
 * @returns {{open: (on: boolean) => void}}
 */
export function createRemotePanel({ root, toggle, desk, ids, page, hand, work, edit }) {
  const host = createRemoteHost({ desk, ids, page, hand, work });
  host.setEdit(edit.get());
  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const title = make("h2", "remote-title", "Remote canvas");
  const lead = make("p", "remote-lead");
  const code = make("div", "remote-code");
  const address = make("p", "remote-address");
  const watching = make("p", "remote-watching");
  watching.setAttribute("role", "status");
  const heavy = make("p", "remote-heavy");
  heavy.setAttribute("role", "status");
  const copy = make("button", "btn quiet", "Copy link");
  copy.type = "button";
  const stop = make("button", "btn", "Stop sharing");
  stop.type = "button";
  const start = make("button", "btn", "Share the canvas");
  start.type = "button";
  const actions = make("div", "remote-actions");
  actions.append(copy, stop, start);
  // Whether a device may change the canvas or only read it: the person's choice, kept between visits.
  const may = make("label", "remote-may");
  const mayBox = /** @type {HTMLInputElement} */ (make("input"));
  mayBox.type = "checkbox";
  mayBox.checked = host.edits();
  may.append(mayBox, make("span", "", "Devices may change the canvas"));
  const note = make("p", "remote-note");
  root.classList.add("remote");
  root.replaceChildren(title, lead, code, address, watching, heavy, may, actions, note);

  /** "off", "opening", "open", "failed" (and what went wrong) or "taken": another page of this machine shares the canvas now. */
  let state = "off";
  let why = "";
  let lost = false;
  /** Whether opening the panel shares the canvas by itself: so until the person has stopped sharing. */
  let eager = true;

  /** An instrument by its tab's name. */
  const named = (id) => id.charAt(0).toUpperCase() + id.slice(1);
  /** Which instruments are too large to share, in words. */
  function tooLarge(ids) {
    if (ids.length === 0) return "";
    const names = ids.map(named);
    if (names.length === 1) return `${names[0]} is too large to share. Devices see it as it last was.`;
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} are too large to share. Devices see them as they last were.`;
  }

  function draw() {
    root.dataset.state = state;
    const url = host.url();
    const count = host.viewers();
    toggle.dataset.sharing = String(state === "open");
    note.textContent = host.edits()
      ? "Anyone on this network who has this address can see the whole canvas and change it, until you stop sharing. What a device changes is made here as a change by your own hand, and work by hand there holds her work as yours does."
      : "Anyone on this network who has this address can see the whole canvas, until you stop sharing. They can only look.";
    lead.textContent =
      state === "open"
        ? "Scan this with a phone or tablet on the same network to hold the canvas in your hand."
        : state === "opening"
          ? "Opening…"
          : state === "failed"
            ? why
            : state === "taken"
              ? "The canvas is now shared from another page on this machine. This one has stopped."
              : "Hold the canvas in your hand while you talk to her on this screen: a phone or tablet on the same network shows it as it is drawn.";
    code.hidden = state !== "open";
    address.hidden = state !== "open";
    watching.hidden = state !== "open";
    const large = state === "open" ? tooLarge(host.heavy()) : "";
    heavy.hidden = large === "";
    if (heavy.textContent !== large) heavy.textContent = large;
    copy.hidden = state !== "open";
    stop.hidden = state !== "open";
    start.hidden = state === "open" || state === "opening";
    start.textContent = state === "failed" ? "Try again" : state === "taken" ? "Share from this page" : "Share the canvas";
    if (state !== "open" || !url) return;
    address.textContent = url;
    watching.textContent = lost ? "The room cannot be reached. Trying again…" : count === 0 ? "No device is watching yet." : count === 1 ? "1 device is watching." : `${count} devices are watching.`;
    if (code.dataset.url === url) return;
    code.dataset.url = url;
    // Dark on light whatever the page's scheme: that is what a camera reads.
    const { side, d } = scanPath(url);
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${side} ${side}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "A code to scan. It opens the canvas on a phone or tablet.");
    svg.setAttribute("shape-rendering", "crispEdges");
    const ground = document.createElementNS(SVG, "rect");
    ground.setAttribute("width", String(side));
    ground.setAttribute("height", String(side));
    ground.setAttribute("fill", "#fff");
    const dark = document.createElementNS(SVG, "path");
    dark.setAttribute("d", d);
    dark.setAttribute("fill", "#000");
    svg.append(ground, dark);
    code.replaceChildren(svg);
  }

  async function share() {
    if (state === "opening" || state === "open") return;
    state = "opening";
    draw();
    try {
      await host.open();
      state = "open";
      lost = false;
    } catch (error) {
      state = "failed";
      why = error instanceof Error ? error.message : "The remote canvas could not be opened.";
    }
    draw();
  }

  host.on("viewers", () => draw());
  host.on("moved", () => draw());
  host.on("lost", () => {
    lost = true;
    draw();
  });
  host.on("found", () => {
    lost = false;
    draw();
  });
  host.on("heavy", () => draw());
  host.on("taken", () => {
    state = "taken";
    delete code.dataset.url;
    draw();
  });
  start.addEventListener("click", share);
  mayBox.addEventListener("change", () => {
    host.setEdit(mayBox.checked);
    edit.set(mayBox.checked);
    draw();
  });
  stop.addEventListener("click", async () => {
    eager = false;
    // The panel says at once that nothing is shared: an address is not shown while its room is being closed.
    state = "off";
    delete code.dataset.url;
    draw();
    await host.close();
    draw();
  });
  copy.addEventListener("click", async () => {
    const url = host.url();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Not copied";
    }
    setTimeout(() => {
      copy.textContent = "Copy link";
    }, 1600);
  });
  draw();

  return {
    open(on) {
      root.hidden = !on;
      // Opening the panel asks for the canvas to be shared: one press shows the code. Once the person has
      // stopped sharing, or while another page keeps the room, it is shared again only by the button here.
      if (on && eager && state === "off") share();
    },
  };
}
