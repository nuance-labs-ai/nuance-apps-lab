/**
 * The desk: every request for the brain, run one at a time in the order it
 * was asked, and reported back to the persona.
 *
 * A request starts when the persona hands off (`handOff`), when she says she
 * is looking and hands nothing off (`promised`), or when the person sends
 * something from the page (`typed`). When it starts, it takes the
 * lines of the conversation the brain has not read, whatever the person
 * attached, and what the board shows: the thing they pointed at, or where
 * they stand. While it runs, the persona is told what the brain is doing;
 * when it ends, the persona is given the line to say, under the hand-off it
 * answers. Every hand-off gets an answer, because the persona waits on each.
 */

/**
 * @typedef {object} Task
 * @property {string} id
 * @property {"handoff"|"typed"} source
 * @property {string[]} delegations the persona's hand-offs this request answers
 * @property {"queued"|"running"|"done"|"failed"|"stopped"} state
 * @property {object|null} [about] what the request is about, when that is not what the board shows as it
 *   starts: what the persona offered, for a request that takes her up on it
 * @property {{who: "person", text: string, typed: true}[]} [made] lines the page wrote for the person, carried
 *   after the conversation's own (`made`)
 * @property {"build"|"carry"} [go] the page's own go-ahead or carry-on, as its request says (`made`)
 */

/** What the persona is told when a request has no answer of its own. */
export const TOLD = Object.freeze({
  failed: "That one did not go through on the page's side. They can ask again.",
  stopped: "The person stopped that request on the page.",
  covered: "Nothing new to do there: the answer you already have covers it.",
});

/** The fewest milliseconds between two progress notes for one request, and the most notes it sends. */
const NOTE_GAP_MS = 5_000;
const NOTES_MAX = 4;
/** How long after a request ends a hand-off with no new words counts as the same request. */
const SAME_REQUEST_MS = 30_000;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "a page";
  }
};

/** Words as they are compared: small letters, no punctuation. */
const plainOf = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The lines a request carries: what the brain has not read, then the page's own. A spoken line the page marks as the
 * words it acted on for a choice (`choice`) that the transcript holds too is sent once, the transcript's line marked.
 *
 * @param {{who: string, text: string, typed?: boolean}[]} heard
 * @param {{who: string, text: string, typed?: boolean, choice?: true}[]} made
 */
export function joined(heard, made) {
  const lines = heard.map((line) => ({ ...line }));
  const own = [];
  for (const line of made) {
    const same = line.choice ? [...lines].reverse().find((one) => one.who === "person" && !one.typed && plainOf(one.text) === plainOf(line.text)) : undefined;
    if (same) same.choice = true;
    else own.push(line);
  }
  return [...lines, ...own];
}

/**
 * @param {object} options
 * @param {ReturnType<import("./transcript.js").createTranscript>} options.transcript
 * @param {(request: {body: object, signal: AbortSignal, onEvent: (event: object) => void}) => Promise<void>} options.run
 *   sends one request to the brain and resolves when its stream ends
 * @param {object} options.tell how the persona hears about requests
 * @param {(delegation: string, text: string) => void} options.tell.progress
 * @param {(delegations: string[], text: string) => void} options.tell.result the line to say, under the first
 *   hand-off (or as plain news with none); the others are closed
 * @param {(text: string) => void} options.tell.typed the person typed a request the desk has taken
 * @param {(delegations: string[]) => void} [options.tell.closed] a request's hand-offs, closed with the covered
 *   sentence when its line is none: told so, whatever else the teller holds back (`make/held.js`); `result` without it
 * @param {() => Promise<{files: object[], camera: object|null}>} options.attach what the person attached, taken
 * @param {(files: object[]) => void} options.restore gives back the files of a request that failed
 * @param {() => string} options.effort
 * @param {() => object|null} options.showing what the board has in front of the person
 * @param {() => boolean} [options.card] whether the board draws the card Build it on the page for something new: a
 *   request says so (`card`) when the card stood as its question was asked or stands as it is sent, and its turn may
 *   write nothing but the page's own go-ahead
 * @param {(showing: object|null) => import("./names.js").Named|null} [options.named] what went with a request
 *   from the board, as the page names it, given what the board shows as the request starts: the part, the
 *   link or the stop the person pointed at, or the file or part they stand on; `null` when nothing of the
 *   kind is worth saying. The desk knows no map, so without this it names picked lines alone
 * @param {(said: string[], delegation: string|null) => boolean|{showing: object|null}} [options.own] whether the
 *   page answers this hand-off by itself (`null` for words the persona handed nothing off for), given each
 *   thing the person has said since the desk last looked;
 *   when it does (`true`), no request is made. It may instead say what the request is about (`{showing}`),
 *   for words that take the persona up on what she offered: the request is made, and carries that
 * @param {(task: Task, lines: {who: string, text: string}[]) => ({leave?: "small", pick?: object}|null
 *   |Promise<{leave?: "small", pick?: object}|null>)} [options.marks] what the page marks a request with as it starts,
 *   beside what it carries (`lines`, the person's last among them): a making call's turn held to the small leave
 *   (`leave`) and what the person picked on the made page (`pick`); `null` for nothing, which every other call's
 *   requests are. A promise holds the request until it is kept
 * @param {(task: Task) => {who: "person", text: string, typed: true}[]} [options.carry] the person's words from before
 *   this call that a request carries first, as theirs, as it starts: none for every call but one that began with them
 * @param {(task: Task, line: string, ok: boolean) => string|null|Promise<string|null>} [options.answer] the line a
 *   request's end gives the persona, as the page would have it: the same by default; another, or `null` for none
 *   (a hand-off it answers is then closed as covered), or a promise of either, which the next request waits on
 * @param {(task: Task, event: object) => void} options.onChange each thing that happens to a request:
 *   `{type: "queued"|"started"|"adopted"|"ended"}`, and every event the brain sends. `started` says what went
 *   with the request in `attached`: `{files: string[], camera: boolean, lines: {path, start, end}|null,
 *   pick: Named|null}`, the names of the attached files, whether a picture from the camera went, the lines
 *   picked on the board, and in `pick` what of the board went, as the page names it (picked lines among
 *   them). `ended` says how it went: `ok`, and for one that did not end well its `code`, the server's
 *   `message`, and the HTTP `status` when the server would not take the request
 * @param {number} [options.settleMs] how long a hand-off waits for the person's last words to settle
 * @param {number} [options.wordsMs] how long a hand-off that came before any words of the person's, with nothing to
 *   carry and no request to join, waits for them to settle
 * @param {(ms: number) => Promise<void>} [options.wait]
 * @param {() => number} [options.now]
 */
export function createDesk({
  transcript,
  run,
  tell,
  attach,
  restore,
  effort,
  showing,
  named = () => null,
  card = () => false,
  own = () => false,
  marks = () => null,
  carry = () => [],
  answer = (task, line) => line,
  onChange,
  settleMs = 300,
  wordsMs = 2_400,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
}) {
  /** @type {Task[]} */
  const queue = [];
  /** @type {(Task & {stopper: AbortController, withdrawn: boolean})|null} */
  let running = null;
  let count = 0;
  let closed = false;
  /** When the last request ended well. */
  let finishedAt = -Infinity;
  /** The newest line a hand-off or a request has looked at: later ones are news. */
  let looked = 0;
  const look = () => {
    looked = transcript.seal();
  };

  function enqueue(source, delegations, about, made = [], go = null) {
    /** @type {Task} */
    const task = { id: `t${++count}`, source, delegations, state: "queued", ...(about === undefined ? {} : { about }), ...(made.length > 0 ? { made } : {}), ...(go ? { go } : {}), ...(card() ? { card: true } : {}) };
    queue.push(task);
    onChange(task, { type: "queued" });
    void pump();
    return task;
  }

  /** Tell the persona what the brain is doing, a few times at most. */
  function noteFor(task, notes, event) {
    const delegation = task.delegations[0];
    if (!delegation || notes.sent >= NOTES_MAX || now() - notes.at < NOTE_GAP_MS) return;
    let text = null;
    if (event.type === "tool" && event.state === "start") {
      const { path, query, url, at } = event.detail ?? {};
      // A pull request's code is other people's text: nothing of it is a note, no name of a file and no words looked for.
      if (event.name === "open_pull_request" || event.name === "read_change" || at === "before" || at === "now") return;
      if (event.name === "read_file" && path) text = `Reading the file ${path.split("/").pop()}.`;
      else if (event.name === "search_code" && query) text = `Searching the code for "${query}".`;
      else if (event.name === "web_search" && query) text = `Searching the web for "${query}".`;
      else if (url) text = `Reading ${hostOf(url)}.`;
    } else if (event.type === "map" && event.op === "open" && !notes.announced.has(event.call)) {
      notes.announced.add(event.call);
      text = "Drawing the project's map: its parts, and how they connect.";
    } else if (event.type === "walk" && event.op === "draft" && event.title && !notes.announced.has(event.call)) {
      notes.announced.add(event.call);
      text = `Choosing the stops for a walkthrough called "${event.title}".`;
    } else if (event.type === "board" && event.op === "draft") {
      if (event.title) notes.titles.set(event.call, event.title);
      // The title is whole once the content starts.
      if (event.append && !notes.announced.has(event.call) && notes.titles.has(event.call)) {
        notes.announced.add(event.call);
        text = `Writing "${notes.titles.get(event.call)}" onto the board.`;
      }
    }
    if (!text) return;
    notes.sent += 1;
    notes.at = now();
    tell.progress(delegation, text);
  }

  async function pump() {
    if (running || closed || queue.length === 0) return;
    const task = queue.shift();
    running = Object.assign(task, { state: "running", stopper: new AbortController(), withdrawn: false });
    const lines = transcript.hold(task.id);
    look();
    const { files, camera } = await attach();
    // What the board has in front of the person is read once, as the question starts: it goes with the
    // question, and the page is told what went. A question about what the persona offered carries that.
    const shown = task.about === undefined ? showing() : task.about;
    const picked = shown?.kind === "file" && shown.start ? { path: shown.path, start: shown.start, end: shown.end } : null;
    onChange(task, {
      type: "started",
      attached: {
        files: files.map((file) => file.name),
        camera: camera !== null,
        lines: picked,
        pick: named(shown) ?? (picked ? { kind: "lines", ...picked } : null),
      },
    });

    // What the page marks the request with is read once, as it starts, as what the board shows is; a page that has
    // the request wait first (a going back not yet answered) says so with a promise of its marks.
    // Words the page carries for the person from before this call go first, as theirs.
    const carried = carry(task) ?? [];
    let marked = marks(task, [...carried, ...lines, ...(task.made ?? [])]);
    if (marked && typeof marked.then === "function") marked = await marked;
    marked = marked ?? {};
    const notes = { sent: 0, at: -Infinity, titles: new Map(), announced: new Set() };
    let line = "";
    let end = null;
    try {
      await run({
        body: {
          source: task.source,
          lines: joined([...carried, ...lines.map(({ who, text, typed }) => ({ who, text, typed }))], task.made ?? []),
          attachments: camera ? [...files, camera] : files,
          showing: shown,
          effort: effort(),
          ...(task.card || card() ? { card: true } : {}),
          ...(task.go ? { go: task.go } : {}),
          ...(marked.leave ? { leave: marked.leave } : {}),
          ...(marked.pick ? { pick: marked.pick } : {}),
        },
        signal: task.stopper.signal,
        onEvent(event) {
          if (event.type === "say") line = event.line;
          if (event.type === "done" || event.type === "error") end = event;
          noteFor(task, notes, event);
          onChange(task, event);
        },
      });
    } catch (error) {
      // A request the server would not take says so with an HTTP status, which tells its refusals apart.
      if (!end) end = { type: "error", code: "refused", status: error?.status, message: error instanceof Error ? error.message : "The request failed." };
    }
    if (task.stopper.signal.aborted) end = { type: "error", code: "stopped", message: "Stopped." };
    else if (!end) end = { type: "error", code: "lost", message: "The connection to the server dropped." };

    const ok = end.type === "done";
    transcript.release(task.id, ok);
    if (!ok) restore(files);
    task.state = ok ? "done" : end.code === "stopped" ? "stopped" : "failed";
    if (ok) finishedAt = now();
    // The page may hold the line, or say its own in its place (`answer`); `null` is nothing to say.
    let said = answer(task, ok ? line : end.code === "stopped" ? TOLD.stopped : TOLD.failed, ok);
    if (said && typeof said.then === "function") said = await said;
    // A hand-off the session withdrew has nobody waiting for its answer.
    if (!closed && !running.withdrawn) {
      if (said !== null) tell.result(task.delegations, said);
      // A request's own hand-offs are closed, never held as a run's: `closed` where the teller has one.
      else if (task.delegations.length > 0 && tell.closed) tell.closed(task.delegations);
      else if (task.delegations.length > 0) tell.result(task.delegations, TOLD.covered);
    }
    onChange(task, { type: "ended", ok, code: ok ? null : end.code, status: ok ? undefined : end.status, message: ok ? null : end.message });
    running = null;
    void pump();
  }

  return {
    /**
     * The persona handed a request off. With new words from the person it is
     * a request of its own, unless the page answers it by itself; with none,
     * it is the persona handing off a request the desk already has, and it
     * joins that one.
     */
    async handOff(delegation) {
      await wait(settleMs);
      if (closed) return;
      // What the person has said since the desk last looked: the words this hand-off is about.
      const heard = () => transcript.due().filter((line) => line.who === "person" && line.id > looked);
      // A hand-off that came before any word of the person's, with nothing to carry and nothing to join: its words are
      // on their way, and it waits for them to settle a while, or a request would go with nothing in it.
      if (transcript.due().length === 0 && !running && queue.length === 0 && now() - finishedAt >= SAME_REQUEST_MS) {
        for (let waited = 0; waited < wordsMs && !heard().some((line) => line.typed || line.settledBy !== null); waited += settleMs) {
          await wait(settleMs);
          if (closed) return;
        }
      }
      const said = heard().map((line) => line.text.trim());
      look();
      // A hand-off the page answers makes no request; its words stay for the next request to carry, as context, unless
      // the page set them aside (`transcript.aside`).
      const answer = own(said, delegation);
      if (answer === true) return;
      const news = said.length > 0;
      if (!news) {
        const open = [running, ...queue].filter(Boolean);
        const same = [...open].reverse().find((task) => task.delegations.length === 0) ?? open[open.length - 1];
        if (same) {
          same.delegations.push(delegation);
          onChange(same, { type: "adopted", delegation });
          return;
        }
        if (now() - finishedAt < SAME_REQUEST_MS) {
          tell.result([delegation], TOLD.covered);
          return;
        }
      }
      enqueue("handoff", [delegation], answer ? answer.showing : undefined);
    },
    /**
     * The persona said she was looking and handed nothing off. What the person has said aloud since the
     * desk last looked is asked for her, as a request with no hand-off to answer: she is given its line as
     * news. With no such words there is nothing to ask: a hand-off, or the person's own typing, has them.
     *
     * @returns {Task|null} the request made, or `null` when none was
     */
    promised() {
      if (closed) return null;
      const said = transcript
        .due()
        .filter((line) => line.who === "person" && !line.typed && line.id > looked)
        .map((line) => line.text.trim());
      if (said.length === 0) return null;
      look();
      const answer = own(said, null);
      if (answer === true) return null;
      return enqueue("handoff", [], answer ? answer.showing : undefined);
    },
    /**
     * The person's words settled while hand-offs of hers wait unanswered (`held`): she handed off before the words,
     * and waits on those hand-offs, so she hands off nothing more for them. When no hand-off has taken the words in
     * the moment after (`wordsMs`), and the hand-offs still wait, the words are asked for under them, as `promised`
     * asks for her; the page's own phrases are the page's, as there, and its line closes them.
     *
     * @param {{readonly waiting: number, take: () => string[]}} held the hand-offs that wait: how many, and
     *   `take`, which gives them over, newest first, to the request made
     * @returns {Promise<Task|null>} the request made, or `null` when none was
     */
    async owed(held) {
      await wait(wordsMs);
      if (closed || held.waiting === 0) return null;
      const said = transcript
        .due()
        .filter((line) => line.who === "person" && !line.typed && line.id > looked)
        .map((line) => line.text.trim());
      if (said.length === 0) return null;
      look();
      const answer = own(said, null);
      if (answer === true) return null;
      return enqueue("handoff", held.take(), answer ? answer.showing : undefined);
    },
    /**
     * The person sent `text` from the page. `about`, when given, is what the request is about in place of
     * what the board shows as it starts: what the persona offered, for words that take her up on it.
     *
     * @param {string} text
     * @param {{showing: object|null}} [about]
     */
    typed(text, about) {
      transcript.type(text);
      tell.typed(text);
      return enqueue("typed", [], about?.showing);
    },
    /**
     * A request of the page's own: `lines` are words the page wrote for the person (their choice of a card, as
     * typed words), carried with whatever the brain has not read yet. Nothing is told to the persona first: the
     * page has given her its own line already. `go` marks the page's go-ahead or carry-on in the request, as a line
     * the person types never is.
     *
     * @param {{who: "person", text: string, typed: true}[]} lines
     * @param {"build"|"carry"|null} [go]
     */
    made(lines, go = null) {
      return enqueue("typed", [], undefined, lines, go);
    },
    /** The person stopped request `id`. */
    stop(id) {
      if (running?.id === id) return running.stopper.abort();
      const at = queue.findIndex((task) => task.id === id);
      if (at === -1) return;
      const [task] = queue.splice(at, 1);
      task.state = "stopped";
      tell.result(task.delegations, TOLD.stopped);
      onChange(task, { type: "ended", ok: false, code: "stopped", message: "Stopped." });
    },
    /** The session withdrew hand-off `delegation`: nobody waits for it any more. */
    withdrawn(delegation) {
      for (const task of [running, ...queue].filter(Boolean)) {
        const at = task.delegations.indexOf(delegation);
        if (at === -1) continue;
        task.delegations.splice(at, 1);
        if (task.source !== "handoff" || task.delegations.length > 0) return;
        if (task === running) {
          running.withdrawn = true;
          running.stopper.abort();
        } else {
          queue.splice(queue.indexOf(task), 1);
          task.state = "stopped";
          onChange(task, { type: "ended", ok: false, code: "stopped", message: "Withdrawn." });
        }
        return;
      }
    },
    /** The session is over: stop everything, and tell nobody. */
    close() {
      closed = true;
      for (const task of queue.splice(0)) {
        task.state = "stopped";
        onChange(task, { type: "ended", ok: false, code: "stopped", message: "The call ended." });
      }
      running?.stopper.abort();
    },
    get busy() {
      return running !== null || queue.length > 0;
    },
    /** How many requests wait their turn behind the one that runs. */
    get waiting() {
      return queue.length;
    },
  };
}
