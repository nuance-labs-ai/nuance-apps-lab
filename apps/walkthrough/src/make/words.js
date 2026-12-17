/**
 * Every sentence the page says for making something new, and every line it
 * gives the persona for it, in one place. The page's own sentences may name
 * the model (as "Thinking by" does); none of hers names the model or the
 * company, a path, or seven digits in a row, since the voice platform drops
 * such a sentence.
 *
 * Shared by the page and the server: the server answers with the same
 * sentences the page shows.
 */

/** Seven digits in a row, spaces, dashes, stops or brackets between them or not: a phone number to the voice platform. */
const DIGITS = /(?:\+?\d[\s().-]*){7}/;
/** A path: anything with a slash, or a home folder's tilde. */
const PATH = /[/\\]|~/;
/** The model's, its maker's, the company's, or another model's name. */
const NAMES = /\b(?:anthropic|claude|fable|mythos|opus|sonnet|haiku|nuance|open\s?ai|chat\s?gpt|gpt[- ]?\d[\w.]*|gemini|deepmind|llama|mistral|qwen|deep\s?seek|grok)\b/i;

/**
 * Whether words the model wrote may stand in a line the persona is given: no seven digits in a row, no path, and
 * no model's or company's name. The voice platform drops a sentence with a phone number in it, and she never
 * names the model or the company.
 *
 * @param {string} text
 * @returns {boolean}
 */
export const speakable = (text) => !DIGITS.test(text) && !PATH.test(text) && !NAMES.test(text);

/** A file's name or a path, as a person would never call a thing they see: a word, a point and an ending, or a slash. */
export const FILE_NAME = /\b[\w-]+\.[a-z][a-z0-9]{0,5}\b|[/\\~]/i;

/** Why a page may start nothing new, by the code the server answers with. */
export const CLOSED = Object.freeze({
  closed: "Starting projects is turned off on this server.",
  not_here: "Something new can be started only on this computer, from the page this server serves.",
  no_model: "No model connected: nothing can be built.",
});

/** The words of the page for something new, at rest and in a call. */
export const WORDS = Object.freeze({
  tab: "Something new",
  tabSketched: "A sketch",
  nameNow: "a name for now",
  // The personas are all women: the second sentence says "She".
  restPage: (name) => `Nothing made yet. Start a call and tell ${name} what you'd like to make. She sketches it here while you talk.`,
  /** The same, while a call is on: she is there to be told. */
  restLive: (name) => `Tell ${name} what you'd like to make. She sketches it here while you talk.`,
  /** A sketch on its way that will not come: refused, or stopped by the person. */
  missed: { failed: "Couldn't sketch it. Say it again, or another way.", cancelled: "Stopped. Nothing was sketched. Say it again, or another way." },
  /** A sketch that tried to lead its frame to another page: it is taken off the board. */
  escaped: (name) => `Couldn't show this sketch: it tried to open another page. Ask ${name} to draw it again.`,
  restMap: "Nothing planned yet.",
  restFlow: "Nothing kept yet.",
  restCode: "Nothing written yet.",
  coming: "A sketch comes here in about half a minute. Nothing is written.",
  sketching: "Sketching…",
  sketch: (n) => (n <= 1 ? "Sketch · nothing written" : `Sketch ${n} · nothing written`),
  decision: (topic) => `A decision for you · ${topic}`,
  gets: "You get",
  costs: "It costs",
  hersPick: (name) => `${name}'s pick`,
  herChoice: (name) => `${name} chose`,
  notHere: (thing) => `Not here: ${thing}.`,
  keptFor: (word) => `Kept for later, in your words: “${word}”.`,
  build: "Build it",
  have: "What you'll have",
  later: "Later:",
  settled: (name) => `${name} settled`,
  sayIfNot: "· say if not:",
  planned: "Planned",
  areaSee: "What you see",
  areaKnows: "What it knows",
  heard: "Heard:",
  chosen: (n) => `card ${n} chosen`,
  /** A card pressed: nothing was said, so nothing is "Heard:". */
  pressed: (n) => `Card ${n} chosen.`,
  sayChoice: (count) => (count > 2 ? "Say “the first one”, “the second one” or “the third one”, or “you decide”." : "Say “the first one” or “the second one”, or “you decide”."),
  sayBuild: "Say “build it”, or change any line.",
  promise: (name) => `Tell ${name} what you'd like to make.`,
  promiseChange: (name, project) => `Tell ${name} what you'd like to change in ${project}.`,
  role: "Thinking and building by",
  /** Over the persona's picker, before a call: she makes it with the person. */
  picker: "Made with",
  /** The sheet that opens a project: its first row, and the sentence under it. */
  fresh: "Make something new",
  freshNote: (name) => `Talk it through with ${name}. Nothing is written until you say “build it”.`,
});

/** Her lines for what the page did itself. */
export const LINES = Object.freeze({
  /** A card chosen by number, by name or by "that one"; by its number alone when its name is not hers to say. */
  chosen: (n, name) => (speakable(name) ? `${NUMBER[n]}. ${first(name.trim())}.` : `${NUMBER[n]} it is.`),
  /** "You decide": her pick, its name in the middle of her sentence. */
  hers: (n, name) => (speakable(name) ? `Then ${NUMBER[n].toLowerCase()}, ${inSentence(name)}. You can change it any time.` : `Then ${NUMBER[n].toLowerCase()}. You can change it any time.`),
});

/** The words the model is sent for a choice, as if typed: the server reads them back (`brain/make/pending.js`). */
export const TYPED = Object.freeze({
  chosen: (n, name) => `I choose ${n}: ${name}.`,
  hers: (n, name) => `You decide: I take your pick, ${n}: ${name}.`,
});

const NUMBER = ["", "One", "Two", "Three"];
/**
 * A card's name inside a sentence: its first letter small, unless the name starts with a word in capitals ("PDF table")
 * or its second word begins with a capital too, a name of its own ("Gull Rock and the day", "Port Haven tides").
 */
export const inSentence = (name) => (/^[A-Z][a-z]/.test(name) && !/^\S+\s+\p{Lu}\p{Ll}/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

// ───────────── the build ─────────────

/** A count said aloud: "Two of three". */
const COUNT = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const counted = (n) => COUNT[n] ?? String(n);
/** A thing's name inside her sentence, or none when it is not hers to say. */
const said = (name) => (typeof name === "string" && name.trim() !== "" && speakable(name) ? inSentence(name.trim()) : "");
/**
 * A step's title as the board quotes it: a title the server cut keeps its "…", with no stop before it; any other loses
 * the stop it ends with, as the sentence around it gives its own.
 */
const quoted = (title) => String(title ?? "").trim().replace(/[\s.!?,;:…]+$/, (end) => (end.includes("…") ? "…" : ""));
/** A title, or a sentence ending with one, closed by a stop: none after a cut title's "…". */
const closed = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);
/**
 * A step's title as she says it: whole, unless the server cut it; a cut one up to its last comma, colon, semicolon or
 * dash, and "that change" when it has none or what is left is under three words. No line of hers ends a title in the
 * middle of a clause.
 */
export const spokenTitle = (title) => {
  const text = quoted(title);
  if (!text.endsWith("…")) return text;
  const body = text.slice(0, -1);
  let at = -1;
  for (const mark of body.matchAll(/[,;:]|\s[-–—]\s|—|–/g)) {
    // A colon or a comma between two digits is inside a time or a number ("18:45", "1,200"): no clause ends there.
    const inNumber = /[:,]/.test(mark[0]) && /\d/.test(body[mark.index - 1] ?? "") && /\d/.test(body[mark.index + 1] ?? "");
    if (!inNumber) at = mark.index;
  }
  const head = at === -1 ? "" : body.slice(0, at).trim();
  return head.split(/\s+/).filter(Boolean).length >= 3 ? head : "that change";
};
const first = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** "is" or "are" after a thing's name: a name whose last word is a plural ("the times") takes "are". */
const is = (name) => (/[^su]s$/i.test(String(name).trim().split(/\s+/).at(-1) ?? "") ? "are" : "is");
/** Things named in one breath: "the chart and the times". */
const listed = (names) => {
  const kept = names.map(said).filter(Boolean);
  return kept.length <= 1 ? (kept[0] ?? "") : `${kept.slice(0, -1).join(", ")} and ${kept.at(-1)}`;
};

/** What the board says of a build: the page's own voice, which may name what her lines may not. */
export const BUILD = Object.freeze({
  building: (who, name, n, m, next) => `${who} is building ${name} · ${n} of ${m}${next ? ` · ${next} next` : ""}`,
  changing: (who, name, next) => `${who} is changing ${name}${next ? ` · ${next} next` : ""}`,
  starting: (who, name) => `${who} is starting ${name}…`,
  onIt: (who) => `${who} is on it…`,
  goingBack: "Going back…",
  opening: "Opening the page…",
  next: (wish) => `Next: “${wish}”`,
  held: (thing, n, m) => `${thing ? `Held after ${thing}` : "Held"} · ${n} of ${m} in · nothing is being written`,
  wait: "Wait",
  stop: "Stop",
  carry: "Carry on",
  stopped: "Stopped. Nothing of it stays.",
  stoppedEarly: "Stopped before anything was written.",
  stoppedBack: "Stopped, and taken back. It's as it was before.",
  stoppedHeld: "Stopped. What was in stays, kept as a step.",
  heldEarly: "Held before anything was written.",
  unreached: "Couldn't reach the server. Try again in a moment.",
  lost: "The page lost the server while it was building. What was written is kept; this page shows it once the server answers again.",
  unsent: (what) => (what === "stop" ? "The stop didn't reach the server. Press Stop again." : "The wait didn't reach the server. Press Wait again."),
  unbound: (name) => `This call isn't making ${name}. End it, and call again from ${name}'s own page.`,
  pillBuilding: "Being built",
  pillChanging: "Being changed",
  pillHeld: (n, m) => `Held · ${n} of ${m} in`,
  pillKept: (n, m) => `Kept · ${n} of ${m} in`,
  pillBuilt: "Built",
  pillChanged: "Changed",
  pillMissing: "Didn't show",
  pillBroken: "Didn't open",
  pillCut: "Cut off",
  pillLost: "Server not reached",
  writing: (thing) => `${thing} · being written`,
  waiting: (thing) => `${thing} · next`,
  missing: (thing) => `${thing} didn't show.`,
  tag: "Being written",
  states: Object.freeze({ planned: "Planned", building: "Written", built: "Built", missing: "Didn't show" }),
  /** The thing being written now, on the Map. */
  nowWriting: "Being written",
  built: "Built",
  see: "You see:",
  changed: "Changed:",
  added: "New:",
  left: "Left as it was:",
  checked: (n, m) => `the page says it opened, no script failed, ${n} of ${m} drew.`,
  checkedLabel: "Checked:",
  notChecked: "Not checked:",
  /** What the page's own check can never say: it counts what drew, not whether it is right. */
  uncheckable: "whether what it shows is right, and how it looks on a phone",
  need: "I need from you ·",
  unchecked: "The page hasn't said it opened yet.",
  broken: (title) => `The page didn't open after “${quoted(title)}”.`,
  blank: (title) => `The page opened after “${quoted(title)}”, but nothing on it drew.`,
  fault: (part) => (part ? `The fault is in ${part}.` : "The page says a script failed."),
  pageSays: "The page says:",
  decision: (topic) => `A decision for you · ${topic}`,
  missingTopic: (thing) => `${thing.toLowerCase()} didn't show`,
  brokenTopic: "the page doesn't open",
  tryAgain: "Try again",
  tryGets: (thing) => `${thing}, written again`,
  tryCosts: "About half a minute",
  leaveOff: (thing) => `Leave ${thing.toLowerCase()} off for now`,
  leaveGets: "The page as it is",
  leaveCosts: (thing) => `${thing} ${is(thing) === "are" ? "stay" : "stays"} off until you ask`,
  leaveBroken: "Leave it for now",
  leaveBrokenCosts: "A page that doesn't open",
  /** With no title of the person's (a first build, or a change the server cut off), the card names what was cut. */
  cut: (title, first = false) => (String(title ?? "").trim() ? `Cut off when the call ended: “${quoted(title)}”.` : first ? "The build was cut off halfway." : "A change was cut off halfway."),
  cutIn: (inside, outside) => `${inside ? `In: ${inside}. ` : ""}${outside ? `Not in: ${outside}. ` : ""}Kept as a step.`,
  tryIt: "Try it",
  openTab: "Open in a tab",
  away: "The page went to another address.",
  openAgain: "Open it again",
  readOnly: (who) => `Opened to read. ${who} changes only projects started here.`,
  now: "Now",
  noSteps: "Nothing kept yet.",
  noFiles: "Nothing written yet.",
  notebook: (name) => `Building ${name}`,
  wrote: (thing) => `Wrote ${thing.toLowerCase()}`,
  writingNow: (thing) => `Writing ${thing.toLowerCase()}…`,
  heldBefore: (thing) => `Held before ${thing.toLowerCase()}`,
  /** The steps' kinds as the Flow says them. */
  kinds: Object.freeze({ started: "Started", built: "Built", change: "Changed", held: "Held", cut: "Cut off when the call ended", edits: "Your own edits", outside: "Made outside Walkthrough" }),
});

/** Her lines for a build: what the page did, given once the server has answered. None names a path, a file or the model. */
export const BUILD_LINES = Object.freeze({
  first: (name) =>
    said(name) && !/[/\\~]/.test(name)
      ? `Building. It'll live in its own folder, Walkthrough, ${name}, and that's the only place I write. I'll tell you when there's something to open.`
      : "Building. It'll live in a folder of its own, and that's the only place I write. I'll tell you when there's something to open.",
  again: "Building.",
  taken: (name) => (said(name) ? `Something called ${name} is there already. Say another name for it.` : "That name is taken already. Say another name for it."),
  badName: "That name won't do for a folder. Say another name for it.",
  refused: "I couldn't start it here. The board says why.",
  cancelled: "Stopped. Nothing was written. Go on.",
  hold: (thing) => (said(thing) ? `Holding after ${said(thing)}. What is it?` : "Holding. What is it?"),
  idle: "Nothing is being built right now.",
  still: "Nothing is at work now.",
  carry: (thing) => (said(thing) ? `Carrying on with ${said(thing)}.` : "Carrying on."),
  stopped: "Stopped, and taken back. The plan's still here; say build it when you want it.",
  stoppedChange: "Stopped, and taken back. It's as it was before.",
  stoppedHeld: "Stopped. What was in stays, kept as a step. Say build it to carry on.",
  heldEarly: "Held before anything was written. Say build it when you're ready.",
  heldBack: "Held before anything was written. It's as it was.",
  ending: "It had just finished that part, so there was nothing to stop. The board shows where it is.",
  unsent: "That didn't reach the work. Press it on the board.",
  unbound: "This call can't write in it. End the call, and call again from its own page.",
  lost: "I've lost touch with the work. What was written is kept; the board shows it once it's back.",
  built: (things) => `It's built${listed(things) ? `, with ${listed(things)}` : ""}. Have a look on the board.`,
  where: (n, m, now, next) =>
    `${counted(n)} of ${counted(m).toLowerCase()} ${n === 1 ? "is" : "are"} in.${said(now) ? ` ${first(said(now))} ${is(now)} being written${said(next) ? `, ${said(next)} ${is(next)} next` : ""}.` : ""} Nothing needed from you.`,
  /** "Where are we?" while a change, or a turn that opened no file, is at work: the edge's own words. */
  whereOnIt: (who) => `${who} is on it.`,
  whereChanging: (who, thing) => (said(thing) ? `${who} is changing ${said(thing)}.` : `${who} is on it.`),
  whereHeld: (n, m, thing) => `${counted(n)} of ${counted(m).toLowerCase()} ${n === 1 ? "is" : "are"} in, held${said(thing) ? ` after ${said(thing)}` : ""}. Say carry on, or stop.`,
  posted: "I will.",
  landed: (thing) => (said(thing) ? `${first(said(thing))} ${is(thing)} in.` : "Another part's in."),
  opens: (things, next) => `It opens now${listed(things) ? `, with ${listed(things)}` : ""}.${said(next) ? ` ${first(said(next))} ${is(next)} next.` : ""}`,
  missing: (things, thing) =>
    `The page opens${listed(things) ? ` with ${listed(things)}` : ""}, but ${said(thing) || "one part"} ${said(thing) && is(thing) === "are" ? "don't" : "doesn't"} show. My mistake. Try ${said(thing) && is(thing) === "are" ? "them" : "it"} again, about half a minute?`,
  broken: "The page doesn't open yet. My mistake. I'd try it again. Try again?",
  blank: "The page opens, but nothing on it shows. My mistake. I'd try it again. Try again?",
  retry: (thing) => (said(thing) ? `Trying ${said(thing)} again.` : "Trying it again."),
  leave: "Left off for now.",
  silent: "It's written, but the page hasn't said it opened yet. Have a look on the board.",
});

/** The words the model is sent for what the page asked of it, as if typed. */
export const BUILD_TYPED = Object.freeze({
  build: "Build it.",
  carry: "Carry on with the plan.",
  retry: (thing) => (thing ? `${thing} didn't show on the page. Try it again.` : "The page didn't open. Try again."),
});

// ───────────── changes and the way back ─────────────

/** The page's words for a change, the pick, Before · After and the way back. */
export const CHANGE = Object.freeze({
  point: "Point",
  before: "Before",
  after: "After",
  oneBack: "Before · one step back",
  oneBackBroke: "Before · one step back, a step that didn't open",
  /** What assistive technology is told of the way back and of Before · After, as each comes. */
  told: {
    undo: (what) => (what ? `Undone: ${closed(what)}` : "Undone."),
    bring: (what) => (what ? `Brought back: ${closed(what)}` : "Brought back."),
    to: (what) => (what ? `Went back to: ${closed(what)}` : "Went back a step."),
    before: "Before, one step back.",
    after: "After: the page now.",
  },
  pointKeys: "With Point on, the arrow keys pick each marked thing in turn.",
  picked: "Picked",
  changing: "Changing",
  changed: "Changed",
  added: "New",
  notSaid: "not said",
  spot: "This spot on the page",
  goes: (thing) => `${thing} goes with what you say next.`,
  letGo: "Let go",
  withThing: (thing) => `with ${thing}`,
  sayAbout: (thing) => `Say what to change about ${inSentence(thing)}.`,
  sayPoint: "Press a thing on the page, or use the arrow keys.",
  sayChanged: "Say “undo that”, “show me before”, or what to change next.",
  sayAfter: "Say “show me after” to see the change again.",
  sayBring: "Say “bring it back”, or what to change next.",
  sayBroke: "Say “take it back” or “mend it”, or ask why.",
  undo: "Undo",
  bring: "Bring it back",
  reached: (n) => `Reached: ${n} ${n === 1 ? "part, the one named." : "parts, the ones named."}`,
  reachedSome: (n) => `Reached: ${n} ${n === 1 ? "part" : "parts"}. Not said:`,
  undone: (what) => (what ? `Undone: ${closed(what)} Say bring it back.` : "Undone. Say bring it back."),
  brought: (what) => (what ? `Brought back: ${closed(what)}` : "Brought back."),
  went: (what) => (what ? `Went back to: ${closed(what)}` : "Went back a step."),
  kept: "Your edits are kept as a step.",
  wide: (n) => `What people read now · ${n} ${n === 1 ? "spot" : "spots"}`,
  /** The wide card's name for assistive technology: a region that scrolls inside itself. */
  wideCard: "What people read now, and what else changed",
  where: "Where it shows",
  was: "Before",
  now: "Now",
  inChange: "in the change",
  notFound: "not found word for word",
  notFoundWhy: "A row not found word for word may still be true: a page can put words together that the change wrote apart. Before and After show it.",
  notChecked: "not checked",
  notCheckedWhy: "A row not checked stands in a part of the change too large to read word for word. Before and After show it.",
  alsoNone: "Also changed: nothing else people read.",
  also: (part, n) => `Also changed: ${part}, ${n} ${n === 1 ? "line" : "lines"} no row covers.`,
  /** Lines of a file that builds no one thing of the plan (a stylesheet, a shared script). */
  otherParts: "the page's look or workings",
  leftLabel: "Left:",
  brokeTitle: (title) => `The page didn't open after “${quoted(title)}”.`,
  touched: (part, alone) => (part ? `The fault is in ${part}, which this change touched.${alone ? " Nothing else was changed." : ""}` : "The page says a script failed."),
  takeBack: "Take it back",
  takeGets: (title) => `The page as it was before “${quoted(title)}”`,
  takeCosts: "The change, for now",
  mend: "Mend it",
  mendGets: "The change, once the page opens",
  mendCosts: "About a minute",
  stepBroke: "Didn't open",
});

/**
 * A step's title as her line names it: a hold's or a cut's head is the board's, never said, and a held or cut first
 * build is "the build". A title she may not tell (a file's name the person said in it, a path) is not named.
 */
const stepSaid = (what) => {
  const bare = String(what ?? "").replace(/^(?:Held|Cut off):\s*/, "");
  if (bare !== String(what ?? "") && /^Built [a-z0-9-]+$/.test(bare)) return "the build";
  const name = spokenTitle(bare);
  return serverCut(what) || !tellable(name) ? "" : said(name);
};

/**
 * Her lines for the way back and a change: given once the server has answered, never naming a path or the model. No
 * line opens with a label and a colon: she would take the label for framing and drop it.
 */
export const BACK_LINES = Object.freeze({
  undone: (what, kept = false) => `${stepSaid(what) ? `Undone. That was ${stepSaid(what)}.` : "Undone."} Say bring it back if you want it.${kept ? " Your own edits are kept as a step." : ""}`,
  brought: (what) => (stepSaid(what) ? `It's back. That was ${stepSaid(what)}.` : "It's back."),
  went: (what, kept = false) => `${stepSaid(what) ? `Gone back to ${stepSaid(what)}.` : "Gone back."} Say bring it back if you want it.${kept ? " Your own edits are kept as a step." : ""}`,
  refused: (code) =>
    code === "no_bring" ? "There's nothing to bring back right now." : code === "nothing_before" ? "There's nothing before that to go back to." : code === "busy" ? "Something's being changed right now. Stop it first, or let it finish." : "I couldn't go back. The board says why.",
  broke: "The page doesn't open after that change. My mistake. I'd take it back. Take it back?",
  mend: "Mending it.",
  /** Before and After only move the board: should she hand them off all the same, the line says only what it shows. */
  before: "That's one step back.",
  after: "That's the page now.",
});

/** The words the model is sent for a change the page asked of it, as if typed. */
export const CHANGE_TYPED = Object.freeze({
  /** Mending the change titled `title`: the step it makes is titled "Mended: {title}" (`brain/make/title.js`). */
  // A cut title keeps its "…": the mend's own title is cut from it, and said as cut.
  mend: (title) => (String(title ?? "").trim() ? `The page didn't open after “${String(title).trim().replace(/[.!?]+$/, "")}”. Mend it.` : "The page didn't open after that change. Mend it."),
});

// ───────────── the record and the next call ─────────────

/** What the server titles a change it cut off itself, after "Cut off: ": its own stop, or a change whose end could not be kept. */
export const SERVER_CUT = Object.freeze({ stopped: "the server stopped", unkept: "a change that could not be kept" });
const serverCut = (title) => /^Cut off:\s*/.test(String(title ?? "")) && Object.values(SERVER_CUT).includes(String(title).replace(/^Cut off:\s*/, "").trim());
/** A mend's own head: "Mended: {the change it mends}", or "Mended the page" when it names none. */
const MENDED = /^Mended(?::\s*| the page$)/;

/**
 * The person's own words in a step's title, without a hold's, a cut's or a mend's head; "" for a title the server
 * gives a step itself: a first build's "Built {name}", a change its own stop or a failed keep cut off, "Mended the
 * page". Quotation marks, her lines and what is sent as the person's take only these.
 *
 * @param {string} title a step's title, with or without its "Cut off: " or "Held: "
 * @returns {string}
 */
export const ownTitle = (title) => {
  const bare = String(title ?? "").replace(/^(?:Held|Cut off):\s*/, "").trim();
  // A cut step's title as the board holds it has lost its head: the server's own words are known by themselves.
  if (/^Built [a-z0-9-]+$/.test(bare) || serverCut(title) || serverCut(`Cut off: ${bare}`) || bare === "Mended the page") return "";
  return bare.replace(/^Mended:\s*/, "").trim();
};

/** Seven digits or more of any script, with any signs between them but letters and a time's colon. */
const DIGITS_ANY = /\+?(?:\p{Nd}[^\p{L}\p{Nd}:]*){6,}\p{Nd}/u;
/** Words split where a name may hide joined to another ("ClaudeCode", "Fable5", "claude_code"). */
const unjoined = (text) => text.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/[\p{Nd}_]+/gu, " ");
/**
 * Whether kept words may stand in a line the page makes for her: speakable, also with digits of any script or
 * any signs between them and with a name joined to another word, and no file's name and no control character.
 *
 * @param {unknown} text
 * @returns {boolean}
 */
export const tellable = (text) =>
  typeof text === "string" && text.trim() !== "" && speakable(text) && speakable(unjoined(text)) && !DIGITS_ANY.test(text) && !FILE_NAME.test(text) && !/\p{Cc}/u.test(text);
/** The person speaking of themselves, or of her: words that hold it are not hers to say back. */
const SPEAKER = /\b(?:i|me|we|us|you|your|yours)\b/i;
/** The person's own: given back, "my" and "our" are "your", "mine" and "ours" are "yours". */
const OWNED = /\b(?:my|our|mine|ours)\b/gi;
/**
 * The person's words as she gives them back in her own sentence: their "my" and "our" are "your", "mine" and "ours"
 * "yours"; "" for words that still speak of the person (I, me, we, us) or of her (you, your, yours). The record, the
 * story and the chip keep the words as said.
 *
 * @param {unknown} words
 * @returns {string}
 */
export function theirs(words) {
  const text = String(words ?? "");
  if (SPEAKER.test(text)) return "";
  return text.replace(OWNED, (word) => (/^[A-Z]/.test(word) ? "Y" : "y") + (/^(?:mine|ours)$/i.test(word) ? "ours" : "our"));
}

/** Kept words inside her sentence, or none when they may not be told. */
const told = (text) => (tellable(text) ? inSentence(text.trim()) : "");

/**
 * A step as she names it inside a sentence: the person's wish in quotation marks, its stop or question mark left to
 * the sentence ("the change “make the times bigger”"); a mend as the mend ("the mend of “make it blue”"); "" for a
 * title of the server's own or one she may not say.
 *
 * @param {string} title a step's title, with or without its "Held: " or "Cut off: "
 * @returns {string}
 */
export function wishOf(title) {
  const mend = MENDED.test(String(title ?? "").replace(/^(?:Held|Cut off):\s*/, ""));
  const own = ownTitle(title);
  const words = own ? told(spokenTitle(own).replace(/[\s.!?]+$/, "")) : "";
  if (mend) return words ? `the mend of “${words}”` : "the mend";
  return words ? `the change “${words}”` : "";
}

/**
 * The step a project is at, as her "where are we?" line names it: a change by the person's wish, a going back, the
 * person's own edits, a change made outside or the start by what they are, never by a title the server gave them.
 *
 * @param {{kind?: string, title?: string}|null|undefined} step
 * @returns {string}
 */
export function stepNamed(step) {
  const title = String(step?.title ?? "");
  if (step?.kind === "back" || /^(?:Undid|Brought back|Went back to):/.test(title)) return "a going back";
  if (step?.kind === "edits") return "your own edits";
  if (step?.kind === "outside") return "a change made outside";
  if (step?.kind === "started") return "the start";
  return wishOf(title) || "the build";
}

/** The board's words for the record, the cut's question and the clock (the story's own are `story.js` `STORY`). */
export const RECORD = Object.freeze({
  /** The cut's card at rest: what she asks first thing next call. */
  cutAsk: (who) => `${who} asks first thing next call: finish it, or take it back?`,
  /** Under her picture once a call cut a change off. */
  cutUnder: (who) => `A change was cut off halfway. ${who} will ask whether to finish it.`,
  /** The cut's two cards in a call. */
  cutTopic: "finish it, or take it back",
  finish: "Finish it",
  finishGets: (title, first = true) => (title ? `The rest of “${quoted(title)}”, written` : first ? "The rest of the build, written" : "The rest of the change, written"),
  finishCosts: "A few minutes of this call",
  takeBack: "Take it back",
  takeGets: (title, first = false) => (title ? `The page as it was before “${quoted(title)}”` : first ? "The page as it was before the build" : "The page as it was before the change"),
  takeCosts: "What of it was written, for now",
  sayCut: "Say “finish it” or “take it back”.",
  /** The board's clock, once under two minutes. */
  clock: "Less than two minutes left in this call.",
  changed: (day) => `changed ${day}`,
  youDecided: "You decided",
  /** A chip of a choice made when told to, whose persona the record does not know. */
  chose: "Chosen for you",
  /** Under her picture once a call ended before a change it had begun kept anything: its wish is next. */
  endedBefore: (who, wish) => `The call ended before ${who} began “${quoted(wish)}”. It's kept as next.`,
});

/** Her lines for the record's phrases, the clock's cards and the clock; none names a path, a file or the model. */
export const RECORD_LINES = Object.freeze({
  keep: "It's kept. Every change is kept until you take it back.",
  keepThat: "It's yours now.",
  keepNothing: "There's nothing of mine to keep now.",
  keepUnsent: "I couldn't keep that just now.",
  nothingDone: "Nothing yet in this call.",
  /** "What did you do?" with nothing done in this call: what the last day got, as her opening says it. */
  nothingYet: (got) => `Nothing yet in this call. Last time you got ${got}.`,
  /**
   * "Where are we?" with nothing at work: the pill's word, the step the project is at, and what stands: nothing at
   * work, the cut's question, or a decision that is the person's.
   */
  rest: (word, step, stands = "Nothing is at work.") => `${word}. The last step was ${step}. ${stands}`,
  restCut: "Finish it, or take it back?",
  restDecision: "One thing is yours to decide first, on the board.",
  /** This call's steps, each the person's wish in her sentence. */
  did: (names) => `So far in this call, ${[].concat(names).join("; then ")}.`,
  /** This call's steps when none of their titles is hers to say. */
  didCount: (n) => (n === 1 ? "One change so far in this call." : `${counted(n)} changes so far in this call.`),
  tookBack: "One of those I took back.",
  nextTime: "Next time. It's on the list.",
  startNow: "Starting. If we're cut off, it's kept as far as it got.",
  finishing: (title) => (wishOf(title) && !FILE_NAME.test(String(title ?? "")) ? `Finishing ${wishOf(title)}.` : "Finishing it."),
  /** The clock, quiet: not hers to say unless it matters. */
  two: "Less than two minutes left.",
  one: "Less than a minute left.",
  /** The day's closing line, once, with under two minutes left and nothing at work. */
  closing: (built, next) => [built ? `Today you got ${built}.` : "", next ? `Next is ${next}${next.endsWith("…") ? "" : "."}` : "", "It's all kept in the project."].filter(Boolean).join(" "),
});

/** The words the model is sent for what the page asked of the record, as if typed. */
export const RECORD_TYPED = Object.freeze({
  /** Finishing a change the call cut off, by its title without its "Cut off: ". */
  finish: (title) => (ownTitle(title) ? `Finish ${ownTitle(title).replace(/[.!?]+$/, "")}.` : "Finish the change that was cut off."),
});

// ───────────── something new, from another project's call ─────────────

/**
 * Something new asked for in a call that explains: her lines for it, given by the page, and what stands under her
 * picture while the offer does. The words in quotes are the person's, kept as they said them.
 */
export const NEXT = Object.freeze({
  offer: "That needs a call of its own. I'll keep your words, and it starts with them when this call ends.",
  ending: "Ending this call. See you on the other side.",
  closed: "Starting something new is turned off here.",
  notice: (words) => (words ? `Next: something new · “${words}”` : "Next: something new"),
  press: "End this call and start it",
  /** The call ended another way: the offer stands, and the press starts it with no call to end. */
  pressAfter: "Start it",
  /** Her opening on the page for something new loaded with the person's words: `words` as said inside her sentence. */
  opening: (words) => `Hi again. You wanted ${words}. Who's it for?`,
});

/** Her lines when the page turns a started project's board to its Map or its Page by the person's own words. */
export const DOWN = Object.freeze({
  /**
   * How the made thing is put together, from the plan alone: the count of the things the person sees, the names of the
   * things it knows that she may say, and a count of those she may not. "Three parts and tide maths. Here's the map."
   *
   * @param {{name: string, area: string}[]} things the plan's things
   */
  together(things) {
    const seen = things.filter((thing) => thing.area === "see").length;
    const known = things.filter((thing) => thing.area === "knows");
    const knows = known.map((thing) => said(thing.name)).filter(Boolean);
    if (seen === 0) return "Here's the map.";
    const parts = seen === 1 ? "One part" : `${counted(seen)} parts`;
    const unsaid = known.length - knows.length;
    if (unsaid > 0) {
      const more = `${counted(unsaid).toLowerCase()} more ${unsaid === 1 ? "thing" : "things"}`;
      return `${parts}${knows.length > 0 ? `, ${knows.join(", ")}` : ""} and ${more}. Here's the map.`;
    }
    const joined = knows.length < 2 ? knows.join("") : `${knows.slice(0, -1).join(", ")} and ${knows[knows.length - 1]}`;
    return `${parts}${joined ? ` and ${joined}` : ""}. Here's the map.`;
  },
});

/** The press beside Point that draws the parts' names over the made page. */
export const LABELS = Object.freeze({ press: "Names" });
