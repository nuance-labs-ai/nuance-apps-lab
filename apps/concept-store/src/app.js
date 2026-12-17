/**
 * The concept store's site: the door, the brands and departments, the
 * floor, Mira's picks, a piece's page, the bag, and Mira herself in the
 * corner. The floor's state is in tools/handlers.js; Mira is reached only
 * through mira.js.
 */
import { TRACK_EVENTS, createAvatarMedia } from "@nuance-app-library/avatar-media";
import { openDevPanelIfAsked } from "@nuance-app-library/dev-panel";
import { createSayBox } from "@nuance-app-library/say-box";

import { brandsOf, departmentsOf, money } from "./catalog.js";
import { createMira } from "./mira.js";
import { createFloor } from "./tools/handlers.js";

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
/** `?debug` (or the panel's own `?dev=1`): the event log. */
const DEBUG = query.has("debug") || query.get("dev") === "1";
/** `?demo=picks` or `?demo=bag`: picks and a piece's page, or a bag, with no call, for layout checks. */
const DEMO = query.get("demo");

/** What a driver reads. */
const timeline = (globalThis.__conceptStore = { events: [], conversationId: null });

/** The store on screen, as the server read it. */
let store = null;
let floor = null;
let conversation = null;
let stopping = null;
/** How many pieces of the floor are drawn, and how many more each "Show more" adds. */
let showCount = 0;
const PAGE = 36;

// ───────────────────────────── log ─────────────────────────────

/** Posts to the server's log. The server drops it unless DEBUG=1. */
function report(kind, detail = {}) {
  timeline.events.push({ at: Date.now(), kind, ...detail });
  void fetch("/debug", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, ...detail, at: Date.now() }),
  }).catch(() => {});
  if (!DEBUG) return;
  const line = document.createElement("div");
  line.textContent = `${new Date().toLocaleTimeString()}  ${kind}  ${JSON.stringify(detail)}`;
  $("log").append(line);
  $("log").scrollTop = $("log").scrollHeight;
}

function status(text) {
  $("status").textContent = text;
}

/** A quiet note to Mira about what the customer did; `reply` asks her to speak. */
function tell(note, { reply = false } = {}) {
  if (note) void conversation?.addContext(note, { reply }).catch(() => {});
}

// ───────────────────────────── drawing ─────────────────────────────

/** A Shopify picture at a width; any other picture as it is. */
function sized(src, width) {
  if (!src.startsWith("https://cdn.shopify.com/")) return src;
  const url = new URL(src);
  url.searchParams.set("width", String(width));
  return url.href;
}

function el(tag, className, text) {
  const made = document.createElement(tag);
  if (className) made.className = className;
  if (text !== undefined) made.textContent = text;
  return made;
}

/** A pressed-or-not button: a nav link, a size, a filter. */
function choice(label, pressed, onClick, className = "chip") {
  const button = el("button", className, label);
  button.type = "button";
  button.setAttribute("aria-pressed", String(pressed));
  button.addEventListener("click", onClick);
  return button;
}

const brandLine = (piece) => `${piece.brand}${piece.line ? ` · ${piece.line}` : ""}`;

function card(piece) {
  const li = el("li", "card");
  li.dataset.piece = piece.id;
  const open = el("button", "card-open");
  open.type = "button";
  open.setAttribute("aria-label", `${piece.brand} ${piece.title}${piece.color ? `, ${piece.color}` : ""}`);
  const image = el("img");
  image.loading = "lazy";
  image.alt = "";
  image.src = sized(piece.image, 520);
  open.append(image, el("span", "brand", brandLine(piece)), el("span", "title", piece.title), el("span", "meta", [piece.color, money(piece.price)].filter(Boolean).join(" · ")));
  open.addEventListener("click", () => opened(piece.id));
  li.append(open);
  return li;
}

function render() {
  const view = floor.view();
  const { brand, department, audience } = view.where;

  $("brands").replaceChildren(...brandsOf(store).map(([name]) => choice(name, name === brand, () => walked({ brand: name === brand ? "" : name, department, audience }), "nav")));
  $("departments").replaceChildren(
    choice("Everything", !department && view.looking === null, () => walked({ brand, department: "", audience }), "nav"),
    ...departmentsOf(store).map(([name]) => choice(name, name === department, () => walked({ brand, department: name, audience }), "nav")),
  );
  $("audiences").replaceChildren(...[["", "All"], ["men", "Men"], ["women", "Women"]].map(([value, label]) => choice(label, value === audience, () => walked({ brand, department, audience: value }))));

  const home = !brand && !department && !audience && view.looking === null;
  $("door").hidden = !home;
  const place = view.looking !== null ? `Mira is looking through${view.looking ? `: ${view.looking}` : " the floor"}` : [audience && `${audience[0].toUpperCase()}${audience.slice(1)}'s`, brand, department].filter(Boolean).join(" · ") || "The floor";
  $("floor-title").textContent = `${place} · ${view.floor.length} pieces`;
  $("audiences").hidden = view.looking !== null;
  $("rack").replaceChildren(...view.floor.slice(0, showCount).map(card));
  $("more").hidden = view.floor.length <= showCount;
  $("more").textContent = `Show more (${view.floor.length - showCount} left)`;

  $("picks").hidden = view.picks === null;
  if (view.picks) {
    $("picks-heading").textContent = view.picks.heading;
    $("picks-items").replaceChildren(...view.picks.pieces.map(card));
  }

  $("piece").hidden = view.open === null;
  if (view.open) {
    const { piece, size } = view.open;
    $("piece-gallery").replaceChildren(
      ...piece.images.map((src, at) => {
        const image = el("img");
        image.alt = at === 0 ? `${piece.title}${piece.color ? ` in ${piece.color}` : ""}` : "";
        image.src = sized(src, 900);
        return image;
      }),
    );
    $("piece-brand").textContent = brandLine(piece);
    $("piece-title").textContent = piece.title;
    $("piece-meta").textContent = [piece.color, money(piece.price)].filter(Boolean).join(" · ");
    $("piece-sizes").replaceChildren(...piece.sizes.map((one) => choice(one, one === size, () => pickedSize(one))));
    $("piece-description").textContent = piece.description;
    $("piece-bag").textContent = view.inBag(piece.id) ? "In your bag · take it out" : piece.sizes.length && !size ? "Add to bag · pick a size" : `Add to bag${size ? ` · ${size}` : ""}`;
    $("piece-ask").hidden = conversation === null;
    $("piece-link").hidden = store.sample === true;
    $("piece-link").href = piece.url;
  }

  $("bag-count").textContent = String(view.bag.length);
  $("bag").hidden = !view.bagOpen;
  $("shade").hidden = view.open === null && !view.bagOpen;
  $("bag-empty").hidden = view.bag.length > 0;
  $("bag-total").textContent = view.bag.length ? `· ${money(view.total)}` : "";
  $("bag-items").replaceChildren(
    ...view.bag.map(({ piece, size }) => {
      const li = el("li");
      const thumb = el("img");
      thumb.alt = "";
      thumb.src = sized(piece.image, 160);
      const name = el("button", "link", `${piece.brand} ${piece.title}`);
      name.type = "button";
      name.addEventListener("click", () => opened(piece.id));
      const what = el("div", "bag-what");
      what.append(name, el("span", "meta", [piece.color, size ? `size ${size}` : piece.sizes.length ? "pick a size" : ""].filter(Boolean).join(" · ")));
      const drop = el("button", "link", "Remove");
      drop.type = "button";
      drop.addEventListener("click", () => bagged(piece.id));
      li.append(thumb, what, el("span", "cost", money(piece.price)), drop);
      return li;
    }),
  );
  // The made-up floor has no store to check out at.
  const carts = store.sample === true ? [] : view.carts;
  const unsized = carts.flatMap((cart) => cart.unsized);
  $("carts").replaceChildren(
    ...carts
      .filter((cart) => cart.url)
      .map((cart) => {
        const link = el("a", "btn primary", `Checkout at ${cart.brand} · ${cart.count} · ${money(cart.total)}`);
        link.href = cart.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.addEventListener("click", () => report("checkout", { brand: cart.brand, count: cart.count }));
        return link;
      }),
  );
  $("carts-note").hidden = view.bag.length === 0;
  $("carts-note").textContent = store.sample === true
    ? "This is the made-up floor: there is no store to check out at."
    : unsized.length
      ? `Pick a size to check out: ${unsized.map((piece) => piece.title).join(", ")}. Open the piece and tap your size, or tell Mira.`
      : "Each button opens that brand's own store with your pieces in its cart. You pay there.";
}

// ───────────────────────────── what the customer does ─────────────────────────────

function opened(id) {
  const note = floor.openPiece(id);
  if (!note) return;
  render();
  report("open", { piece: id });
  tell(note);
}

function walked(where) {
  const note = floor.walk(where);
  showCount = PAGE;
  render();
  $("floor").scrollIntoView({ block: "start", behavior: "smooth" });
  report("walk", where);
  tell(note);
}

function pickedSize(size) {
  const note = floor.pickSize(size);
  if (!note) return;
  render();
  report("size", { size });
  tell(note);
}

function bagged(id) {
  const note = floor.toggleBag(id);
  if (!note) return;
  render();
  report("bag", { piece: id });
  tell(note);
}

/**
 * A picture as a small JPEG `data:` URL, for Mira to look at, or
 * null when it cannot be read. 448 px on the long side keeps the tool result
 * well inside one event.
 */
async function photoOf(src, long = 448, waitMs = 6000) {
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = sized(src, long);
    // A picture that never arrives must not leave her call unanswered.
    await Promise.race([
      image.decode(),
      new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error("the photo took too long")), waitMs);
      }),
    ]);
    const scale = Math.min(1, long / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

async function answerCall(live, call) {
  const result = floor.run(call.name, call.arguments);
  if ((call.name === "walk_to" || call.name === "search_store") && !result.isError) showCount = PAGE;
  render();
  let output = result.output;
  let photo = null;
  if (result.photo) {
    photo = await photoOf(floor.piece(result.photo).image);
    output += photo ? " Its photo is attached: answer from what you see in it." : " Its photo could not be loaded: answer from the description, and say you could not see it.";
  } else if (call.name === "show_pieces" && !result.isError) {
    $("picks").scrollIntoView({ block: "start", behavior: "smooth" });
  } else if (call.name === "walk_to" && !result.isError) {
    $("floor").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  report("tool", { name: call.name, arguments: call.arguments, output, isError: result.isError === true, photo: photo ? photo.length : 0 });
  await live.sendToolResult(call.callId, output, { photo, isError: result.isError }).catch(() => {});
}

async function stock() {
  $("toggle").disabled = true;
  $("door-enter").disabled = true;
  try {
    const answer = await fetch("/catalog");
    const body = await answer.json().catch(() => ({}));
    if (!answer.ok) throw new Error(body.error ?? "The store could not be stocked.");
    store = body;
    floor = createFloor(store);
    showCount = PAGE;
    $("door-text").textContent = `Mira keeps this floor: ${brandsOf(store).map(([name]) => name).join(", ")}. Step in and she will say hello, show you round, and find the right piece with you.`;
    render();
    status(`${store.pieces.length} pieces on the floor${body.missing?.length ? ` (not ${body.missing.join(", ")} today)` : ""}. Mira is at the door.`);
    report("store", { pieces: store.pieces.length, missing: body.missing ?? [] });
  } catch (error) {
    status(String(error?.message ?? error));
  } finally {
    $("toggle").disabled = store === null;
    $("door-enter").disabled = store === null;
  }
}

// ───────────────────────────── the call ─────────────────────────────

function visitorId() {
  const fresh = () => `concept-${crypto.randomUUID()}`;
  try {
    const kept = localStorage.getItem("concept-store.visitor");
    if (kept && /^concept-[0-9a-f-]{36}$/.test(kept)) return kept;
    const made = fresh();
    localStorage.setItem("concept-store.visitor", made);
    return made;
  } catch {
    return fresh();
  }
}

const media = createAvatarMedia({
  getAvatar: () => conversation?.avatar,
  video: $("video"),
  audio: $("audio"),
  onMissing: (names) => {
    if (conversation !== null) report("media.missing", { missing: names });
  },
});

const sayBox = createSayBox({
  container: $("say-here"),
  getConversation: () => conversation?.raw ?? null,
  placeholder: "or type to Mira",
  onSent: (text) => report("typed", { text }),
  onProblem: (why) => report("typed.problem", { why }),
});

function setButton(state) {
  const button = $("toggle");
  button.dataset.state = state;
  button.textContent = state === "live" ? "End the call" : state === "waiting" ? "Cancel" : state === "joining" ? "Mira is coming…" : "Talk to Mira";
  button.disabled = state === "joining";
  $("door-enter").disabled = state !== "idle";
  $("door-enter").textContent = state === "live" ? "Mira is with you" : "Come in · talk to Mira";
}

/** A failed start, in words a person can act on. */
function startProblem(error) {
  const text = String(error?.message ?? error);
  const device = error?.device ?? /media access failed: (\w+)/.exec(text)?.[1];
  const reason = error?.reason ?? /media access failed: \w+ ([\w-]+)/.exec(text)?.[1];
  if (device === "microphone") {
    if (reason === "permission-denied") return "Mira needs your microphone. Allow it for this page, then come in again.";
    if (reason === "device-not-found") return "No microphone was found. Plug one in, then come in again.";
    if (reason === "device-in-use") return "Your microphone is busy in another app. Close it, then come in again.";
  }
  if (error?.name === "ActiveSessionError" || /409|active conversations?|as many as your plan|already exists/i.test(text)) {
    return "Mira is with another customer right now. Try again in a minute.";
  }
  if (/429|too many/i.test(text)) return "Too many tries in a row. Wait a few seconds and come in again.";
  return `Mira could not come to the door: ${text}`;
}

function working(on) {
  $("working").hidden = !on;
}

function listen(live) {
  const mine = () => conversation === live;
  live.watch({
    toolCall: (call) => {
      if (!mine()) {
        void live.sendToolResult(call.callId, "This call has ended.", { isError: true }).catch(() => {});
        return;
      }
      void answerCall(live, call);
    },
    herWords: (text) => {
      if (!mine()) return;
      working(false);
      // Her words are heard, not read: the text is kept for drivers and screen readers, and shown under ?debug.
      const box = $("captions");
      box.textContent = `${box.dataset.open === "1" ? box.textContent : ""}${text}`;
      box.dataset.open = "1";
    },
    replyEnded: ({ answer }) => {
      if (!mine()) return;
      const box = $("captions");
      if (box.dataset.open === "1" && box.textContent.trim()) report("turn", { who: "mira", text: box.textContent.trim(), answer });
      box.dataset.open = "0";
    },
    handedOff: () => {
      if (!mine()) return;
      working(true);
      report("handoff");
    },
    speaking: (on) => {
      if (mine()) $("persona").classList.toggle("talk", on);
    },
    change: (event) => {
      if (!mine()) return;
      if (TRACK_EVENTS.includes(event?.type)) media.attach();
      if (event?.type === "queue-changed") {
        status(event.position > 0 ? `Mira is with another customer. You are number ${event.position} in line.` : "You are next.");
      } else if (event?.type === "state-changed" && event.state === "connected") {
        report("session", { conversation: live.id ?? null });
      } else if (event?.type === "session-ended") {
        report("session.ended", { code: event.endReason ?? null, reason: event.reason });
        ended(stopping === live ? "Mira has stepped away." : `${event.message ?? "The call ended."}`, live);
      }
    },
  });
}

async function start() {
  stopping = null;
  setButton("joining");
  document.body.dataset.phase = "calling";
  status("Mira is coming to the door…");
  let live = null;
  try {
    live = await createMira({ endUserId: visitorId() });
    conversation = live;
    setButton("waiting");
    listen(live);
    openDevPanelIfAsked(live.raw, { serverLog: "/debug" });
    await live.connect();
    // A session the server ended while it joined: `session-ended` has run `ended()` already.
    if (conversation !== live) return;
    timeline.conversationId = live.id ?? null;
    media.attach();
    media.watch?.();
    setButton("live");
    document.body.dataset.phase = "live";
    status("Mira is with you. Tell her what you are after, or just look round.");
    sayBox.open();
    render();
  } catch (error) {
    report("start.failed", { message: String(error?.message ?? error) });
    if (live !== null && stopping === live) return;
    void live?.end().catch(() => {});
    ended(startProblem(error), live);
  }
}

function ended(why, live = conversation) {
  if (live !== conversation) return;
  sayBox.close();
  media.reset();
  conversation = null;
  working(false);
  $("persona").classList.remove("talk");
  setButton("idle");
  document.body.dataset.phase = "idle";
  status(why);
  if (floor) render();
}

function stop() {
  const live = conversation;
  stopping = live;
  void live?.end().catch(() => {});
  ended("Mira has stepped away.", live);
}

// ───────────────────────────── the taps ─────────────────────────────

$("toggle").addEventListener("click", () => {
  const state = $("toggle").dataset.state;
  if (state === "idle" && store) void start();
  else if (state === "live" || state === "waiting") stop();
});

$("door-enter").addEventListener("click", () => {
  if ($("toggle").dataset.state === "idle" && store) void start();
});

$("home").addEventListener("click", () => {
  if (!floor) return;
  walked({});
  scrollTo({ top: 0, behavior: "smooth" });
});

$("more").addEventListener("click", () => {
  showCount += PAGE;
  render();
});

$("piece-close").addEventListener("click", () => {
  floor.closePiece();
  render();
});

$("piece-bag").addEventListener("click", () => {
  const open = floor.view().open;
  if (open) bagged(open.piece.id);
});

/** The one tap that asks Mira to speak about what the customer is looking at. */
$("piece-ask").addEventListener("click", () => {
  const open = floor.view().open;
  if (!open) return;
  report("ask", { piece: open.piece.id });
  tell(`The customer pressed "Ask Mira about this" on the piece that is open (id ${open.piece.id}; never say the id aloud). Hand it to your backend for a closer look, then say what you think of it for them.`, { reply: true });
});

$("bag-open").addEventListener("click", () => {
  floor?.setBagOpen(true);
  render();
});

$("bag-close").addEventListener("click", () => {
  floor.setBagOpen(false);
  render();
});

$("shade").addEventListener("click", () => {
  floor.closePiece();
  floor.setBagOpen(false);
  render();
});

window.addEventListener("beforeunload", () => {
  void conversation?.end().catch(() => {});
});

document.body.classList.toggle("debug", DEBUG);
if (DEBUG) {
  $("debug").hidden = false;
  $("debug").open = query.has("debug");
}

await stock();

if (DEMO && floor) {
  const [first, second, third] = store.pieces;
  floor.run("show_pieces", { ids: [first, second, third].filter(Boolean).map((piece) => piece.id), heading: "For a cold, wet commute" });
  floor.run("bag", { id: first.id, size: first.sizes[0] ?? "", in: true });
  if (second) floor.run("bag", { id: second.id, in: true });
  if (DEMO === "bag") floor.run("checkout", {});
  else floor.run("look_closer", { id: first.id });
  render();
  $("captions").textContent = "Welcome in. We've a few good coats on the floor today; what brings you by?";
}
