/**
 * The stage: the persona's column, and every state of the call as the
 * person sees it. Her picture (a still of the persona who is picked, until
 * her video plays) with the line that names the model; the lines under her,
 * which say what the page is for, how the call is going and why it ended;
 * the notices about the call; the captions; the personas to pick from; the
 * one action of the call (Start, Cancel, End, Talk again, Try again); the
 * clock; and the person's microphone and camera switches.
 */
import { createSegmented } from "./segmented.js";
import { cameraProblem } from "./sentences.js";
import mira from "./stills/mira.webp";

/** A frame from a real call with each persona, by her id: what her picture shows while no video plays. */
const STILLS = { mira };

/** A notice's mark, by its kind: typographic symbols, hidden from assistive technology. */
const MARKS = { failed: "✕", caution: "▲", notice: "●" };
/** The order notices stack in: what failed first. */
const ORDER = ["failed", "caution", "notice"];
/** How long Cancel ignores a press after it takes Start's place, so a double press on Start does not cancel. */
const ARM_MS = 500;
/** How long a live call may show her still before the page says that her picture is still to come. */
const PICTURE_MS = 5_000;

/**
 * @typedef {"failed"|"caution"|"notice"} NoticeKind what a notice is: something that failed (said at once to
 *   assistive technology), something to mind, or plain news, which the person can put away
 * @typedef {{label: string, onPress: () => void, under?: boolean}} NoticeAction the one thing a notice offers to do:
 *   its button's word, and what a press does; `under`: the press goes under the words where both do not fit beside
 *   each other, and long words are cut to three lines
 */

/**
 * @typedef {object} Stage
 * @property {(state: "idle"|"joining"|"live"|"ended") => void} setCall shows the call's state: which picture
 *   of her shows (her video in a live call, once it has a picture; her still otherwise), what the lines under
 *   her and the action say, and which of the call's buttons can be pressed. A call that starts to join clears
 *   what was said about the last one. When the change hid the button that had the keyboard's focus, the focus
 *   goes to the button that took its place
 * @property {(text: string, kind?: NoticeKind, key?: string, action?: NoticeAction) => void} status with `text`
 *   alone, the state's one sentence: the wait while a call joins, or why the call that is over ended (`""` puts
 *   back the line the state rests on). With a `kind`, a notice of its own under those lines, one per `key`
 *   (`"call"` when none is given); `""` takes that key's notice away and no other. A `failed` notice under
 *   `"call"` is a start that failed: while it shows, the action reads Try again. A notice given an `action`
 *   carries that button, and stays until it is taken away: the person cannot put it away themselves
 * @property {(until: number) => void} hold says until when the person may not start a call, in milliseconds
 *   since the epoch: 0 lets them, `Infinity` is for good, and the action then reads Call ended
 * @property {(brain: {label: string, live: boolean}) => void} showBrain names the model that does the
 *   thinking, or says that none is connected (`live` false)
 * @property {(working: boolean) => void} busy whether the model is at work
 * @property {(name: string) => void} showPersona names the persona of the call on her video
 * @property {() => {id: string, name: string}} picked the persona the person picked
 * @property {(captions: import("./captions.js").Captions) => void} caption shows what is being said: her
 *   words under her picture, and the person's in the row under those. A reply she has finished stays as what
 *   she said last, until her next one begins
 * @property {(on: boolean) => void} speaking whether the persona is speaking
 * @property {() => void} micChanged the call's microphone changed: the switch, and the choice of microphone
 *   where it shows, read it again
 * @property {() => void} reset puts back what a call changed, once it is over: the camera is turned off, the
 *   microphone reads as on, and her speaking state, the model's work, the clock, the captions, what she said
 *   last and the notices the stage raised itself are cleared
 */

/**
 * @typedef {object} Lines what the words under her picture say of the page
 * @property {(name: string) => string} promise the first line before a call
 * @property {(brain: {label: string, live: boolean}, name: string) => string} sentence the sentence under it,
 *   once the page knows which model thinks
 * @property {string} role the words before the model's name
 * @property {string} [picker] the words over the persona's picker before a call
 */

/** The words of the page that explains code. */
const LINES = Object.freeze({
  promise: (name) => `Ask ${name} how this code works.`,
  sentence: (brain, name) => (brain.live ? `${brain.label} reads the code and picks the lines, and ${name} explains them out loud.` : `No model is connected, so ${name} plays a short demo instead of reading this code.`),
  role: "Thinking by",
});

/**
 * @param {object} options
 * @param {object} options.el the column's elements
 * @param {HTMLElement} options.el.frame her picture's frame: it carries the picture's shape (`--aspect`),
 *   whether she is speaking (`data-speaking`) and which picture shows (`data-picture`, `still` or `video`)
 * @param {HTMLVideoElement} options.el.video her video
 * @param {HTMLImageElement} options.el.still her still
 * @param {HTMLElement} options.el.introLine the first line under her picture: the promise, or who is being
 *   called
 * @param {HTMLElement} options.el.sentence the sentence under the promise: who reads and who explains
 * @param {HTMLElement} options.el.status the state line: the state's one sentence, read out as it changes
 * @param {HTMLElement} options.el.notices where the call's notices stack
 * @param {HTMLElement} options.el.caption her words
 * @param {HTMLElement} options.el.past what she said last: her reply, once she has finished it
 * @param {HTMLElement} options.el.heard the person's words, in the row under hers
 * @param {HTMLElement} options.el.picker the radiogroup of personas, each radio with its id in `data-persona`
 * @param {HTMLElement} options.el.pickerBox the picker with its label
 * @param {HTMLElement} options.el.pickerLabel the label over the picker
 * @param {HTMLButtonElement} options.el.start
 * @param {HTMLButtonElement} options.el.end
 * @param {HTMLElement} options.el.note the note under Start
 * @param {HTMLElement} options.el.clock
 * @param {HTMLElement} options.el.brain the line that names the model
 * @param {HTMLElement} options.el.brainRole the words before the model's name
 * @param {HTMLElement} options.el.brainName
 * @param {HTMLElement} options.el.brainWork says the model is at work, to assistive technology
 * @param {HTMLButtonElement} options.el.mic
 * @param {HTMLButtonElement} options.el.camera
 * @param {() => string} options.personaName the persona of the call that is on, or of the last one
 * @param {() => boolean} [options.kept] whether the board or the notebook holds something of an earlier call,
 *   which a new call with the same persona picks up and one with another clears
 * @param {{readonly on: boolean, start: () => Promise<void>, stop: () => void}} options.camera the person's camera
 * @param {() => ({isMuted: boolean, muteAudio: () => Promise<void>, unmuteAudio: () => Promise<void>,
 *   microphoneId?: string|null, setMicrophone?: (deviceId: string) => Promise<void>}|null|undefined)}
 *   options.microphone the person's microphone in the call that is on, or nothing when there is no call
 * @param {() => number} options.endsAt when the call that is on ends, in milliseconds since the epoch; 0 when
 *   there is no call, or the session has not said
 * @param {() => void} options.onStart the person asked to start a call
 * @param {() => void} options.onEnd the person asked to end the call, or to cancel one that is joining
 * @param {(name: string) => void} [options.onPick] the person picked another persona
 * @param {Lines} [options.lines] the words under her picture that say what the page is for; today's, unless the
 *   page is another's (the page for something new)
 * @returns {Stage}
 */
export function createStage({ el, personaName, kept = () => false, camera, microphone, endsAt, onStart, onEnd, onPick = () => {}, lines = LINES }) {
  /** The call's state, as `setCall` was last told. */
  let call = "idle";
  /** The state's one sentence, as `status` was last told; `""` when the state rests on its own line. */
  let stated = "";
  /** Which model does the thinking, once the page knows. */
  let brain = null;
  /** The call's notices, by key, each with its banner. */
  const notices = new Map();
  /** When Cancel starts to answer a press. */
  let armedAt = 0;
  /** Until when Start cannot be pressed, and the timer that lets it go. */
  let heldUntil = 0;
  let release = 0;
  /** Whether the person's microphone is off, as the call last said. */
  let muted = false;
  /** Whether a live call has waited long enough for her picture to say so, and the timer that says it. */
  let late = false;
  let pictureDue = 0;
  /** Her reply, as the captions last gave it: what stays as said once she has finished it. */
  let reply = "";

  const faces = createSegmented({
    group: el.picker,
    onPick(face) {
      showStill();
      draw();
      onPick(face.textContent);
    },
  });
  const pickedName = () => faces.picked().textContent;

  // ───────────── her picture ─────────────

  const playing = () => call === "live" && el.video.videoWidth > 0;

  /**
   * Which picture shows. Her video shows once the call is live and it has a picture; her still shows until then
   * and again after, so her track arriving while the call is joining does not empty the frame. The frame takes
   * the shape of the one that shows, so nothing of it is cropped, and only that one is read out.
   */
  function showPicture() {
    const video = playing();
    const [width, height] = video ? [el.video.videoWidth, el.video.videoHeight] : [el.still.naturalWidth, el.still.naturalHeight];
    el.frame.dataset.picture = video ? "video" : "still";
    if (width && height) el.frame.style.setProperty("--aspect", String(width / height));
    // The one that does not show is clear, and still in the page: it is kept from being read out as well.
    el.video.setAttribute("aria-hidden", String(!video));
    el.still.setAttribute("aria-hidden", String(video));
    if (!video) return;
    clearTimeout(pictureDue);
    if (late) {
      late = false;
      drawLines();
    }
  }

  /** A live call whose picture has not come is given a moment, then the state line says it is on its way. */
  function awaitPicture() {
    clearTimeout(pictureDue);
    late = false;
    if (call !== "live" || playing()) return;
    pictureDue = setTimeout(() => {
      late = true;
      drawLines();
    }, PICTURE_MS);
  }

  function showStill() {
    const name = pickedName();
    el.still.src = STILLS[faces.picked().dataset.persona];
    el.still.alt = `${name}, an AI`;
    // Her video is named for the call's persona once a call starts; until then it follows the choice.
    if (call !== "joining" && call !== "live") el.video.setAttribute("aria-label", `${name}, an AI`);
  }
  el.still.addEventListener("load", showPicture);
  // Her video says when it first has a picture, and each time the picture's size changes.
  el.video.addEventListener("resize", showPicture);

  // ───────────── the lines under her ─────────────

  /**
   * Writes `text` where it differs from what is there. The state line is a live region, and the same words set
   * again would be read out again.
   */
  function write(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  /** Whether the last start failed: the notice under `call` says why, and the action offers another try. */
  const failedStart = () => notices.get("call")?.kind === "failed";

  /** The line a state rests on when the call has nothing else to say. */
  function resting() {
    if (call === "idle") return failedStart() ? "" : `Press Start to talk to ${pickedName()}.`;
    if (call !== "live") return "";
    if (muted) return `Your microphone is off, so ${personaName()} can't hear you.`;
    return late ? `${personaName()}'s picture is on its way.` : "";
  }

  function drawLines() {
    const name = pickedName();
    // Before a call the first line is the page's promise. Once a call is over the state line takes its place
    // to say why it ended, and the promise comes back only when nothing ended: a start that was cancelled, or
    // that failed. The reason is on the state line because that line is read out, and a call can end by itself.
    const promised = call === "idle" || (call === "ended" && stated === "");
    write(el.introLine, call === "joining" ? `Calling ${personaName()}…` : promised ? lines.promise(name) : "");
    write(el.sentence, call !== "idle" || !brain ? "" : lines.sentence(brain, name));
    write(el.status, stated || resting());
    el.status.dataset.resting = String(stated === "");
    // A microphone that is off is a caution, said where the person looks while they talk.
    el.status.dataset.tone = stated === "" && call === "live" && muted ? "caution" : "";
  }

  /** The action, the picker and the note under them, for the state the call is in. */
  function drawAction() {
    const live = call === "live";
    const joining = call === "joining";
    const name = pickedName();
    for (const control of [el.mic, el.camera]) control.disabled = !live;
    el.end.disabled = !live && !joining;
    write(el.end, joining ? "Cancel" : "End");
    el.end.className = joining ? "btn quiet big" : "btn danger";

    const forGood = heldUntil === Infinity;
    // What a new call keeps: the same persona picks the earlier one up, another starts over.
    const again = call === "ended" && kept();
    const other = again && name !== personaName();
    el.start.disabled = Date.now() < heldUntil;
    write(el.start, failedStart() ? "Try again" : forGood ? "Call ended" : call !== "ended" ? "Start" : other ? `Start fresh with ${name}` : "Talk again");
    write(el.pickerLabel, call === "ended" ? "Talk again with" : (lines.picker ?? "Explained by"));
    el.pickerBox.hidden = forGood;
    write(
      el.note,
      forGood
        ? ""
        : !again
          ? `Uses your microphone while the call is on. ${name} is an AI.`
          : other
            ? `${name} starts fresh. This board and notebook will be cleared.`
            : `${name} picks up from this board and notebook.`,
    );
    el.note.dataset.tone = other ? "caution" : "";
  }

  function draw() {
    drawLines();
    drawAction();
  }

  // ───────────── the call's notices ─────────────

  /** Shows the rest of a stack that is folded. It is in the page only while there is more than one notice. */
  const fold = document.createElement("button");
  fold.type = "button";
  fold.className = "btn text small notices-all";
  fold.addEventListener("click", () => {
    el.notices.dataset.open = String(el.notices.dataset.open !== "true");
    drawFold();
  });

  function drawFold() {
    if (notices.size < 2) {
      fold.remove();
      delete el.notices.dataset.open;
      return;
    }
    fold.textContent = el.notices.dataset.open === "true" ? "Show less" : "Show all";
    if (fold.parentNode !== el.notices) el.notices.append(fold);
  }

  /** Where the keyboard's focus goes when the notice whose button had it is put away. */
  function heirOf(key) {
    if (key === "camera") return el.camera;
    if (key === "mute") return el.mic;
    return call === "live" ? el.mic : call === "joining" ? el.end : el.start;
  }

  /**
   * Shows, changes or (with `""`) takes away the notice under `key`. Each notice keeps its banner for as long
   * as it shows, and the others are left as they are: the stack is a live region, and a banner that was put
   * back would be read out again. A notice shown `once` carries a button that puts it away; one with an `action`
   * carries the button that does it instead.
   */
  function notice(key, text, kind = "caution", once = false, action = null) {
    const shown = notices.get(key);
    if (shown && (text === "" || shown.kind !== kind || shown.once !== once || (shown.action === null) !== (action === null))) {
      const focused = shown.node.contains(document.activeElement);
      shown.node.remove();
      notices.delete(key);
      if (focused && text === "") heirOf(key).focus();
    }
    if (text !== "" && notices.has(key)) {
      if (shown.text !== text) {
        shown.text = text;
        shown.words.textContent = text;
        if (action) shown.words.title = text;
      }
      // The button stays, and does what it was last given to do.
      shown.action = action;
    } else if (text !== "") {
      const node = document.createElement("div");
      node.className = kind === "notice" ? "banner" : "banner caution";
      node.dataset.kind = kind;
      // What failed is said at once; the rest waits its turn, as the stack's own role has it.
      if (kind === "failed") node.setAttribute("role", "alert");
      const mark = document.createElement("span");
      mark.className = "banner-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.textContent = MARKS[kind];
      const words = document.createElement("p");
      words.textContent = text;
      // A notice with a press may cut its words short on the screen (`stage.css`): its title keeps them whole.
      if (action) words.title = text;
      node.append(mark, words);
      if (action) {
        // A notice whose words ask for more of the row than its press (`stage.css`).
        if (action.under) node.dataset.under = "true";
        const act = document.createElement("button");
        act.type = "button";
        act.className = "btn text small banner-act";
        act.textContent = action.label;
        act.addEventListener("click", () => notices.get(key)?.action?.onPress());
        node.append(act);
      } else if (once) {
        const away = document.createElement("button");
        away.type = "button";
        away.className = "btn text icon banner-away";
        away.textContent = "✕";
        away.setAttribute("aria-label", "Dismiss");
        away.addEventListener("click", () => notice(key, ""));
        node.append(away);
      }
      // The notice that the person is not heard carries the choice of microphone, when there is one to make.
      if (key === "mic") {
        node.append(pick);
        void listMics();
      }
      // What failed stacks first, then cautions, then news; within a kind, the newest is last. The button that
      // unfolds the stack, which has no kind, stays at its end.
      const after = [...el.notices.children].find((other) => other === fold || ORDER.indexOf(other.dataset.kind) > ORDER.indexOf(kind));
      el.notices.insertBefore(node, after ?? null);
      notices.set(key, { kind, text, once, action, node, words });
    }
    drawFold();
    draw();
  }

  // ───────────── which microphone ─────────────

  /**
   * The notice kept under `mic` says the person is not heard. When they have more than one microphone it
   * carries the choice of which one the call listens to: the way out may be the other one.
   */
  const pick = document.createElement("label");
  pick.className = "mic-pick";
  pick.hidden = true;
  const pickName = document.createElement("span");
  pickName.className = "label";
  pickName.textContent = "Microphone";
  const pickBox = document.createElement("span");
  pickBox.className = "mic-menu";
  const mics = document.createElement("select");
  mics.className = "field small";
  pickBox.append(mics);
  pick.append(pickName, pickBox);
  mics.addEventListener("change", () => void microphone()?.setMicrophone?.(mics.value).catch(() => {}));

  /**
   * Reads the person's microphones again, and marks the one the call listens to. The entries a browser adds
   * for its own defaults are left out; when the call is on one of them, the microphone it stands for is marked.
   */
  async function listMics() {
    let inputs = [];
    try {
      inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput" && device.label);
    } catch {
      // The browser gives no list: there is no choice to offer.
    }
    const real = inputs.filter((input) => !["default", "communications"].includes(input.deviceId));
    const used = inputs.find((input) => input.deviceId === microphone()?.microphoneId);
    const marked = real.find((input) => input === used) ?? real.find((input) => used?.label.endsWith(input.label));
    mics.replaceChildren(...real.map((input) => new Option(input.label, input.deviceId)));
    mics.value = marked?.deviceId ?? "";
    pick.hidden = real.length < 2;
  }
  navigator.mediaDevices?.addEventListener?.("devicechange", () => notices.has("mic") && void listMics());

  function status(text, kind, key = "call", action = null) {
    if (kind) return notice(key, text, kind, kind === "notice" && !action, action);
    stated = text;
    drawLines();
  }

  function hold(until) {
    clearTimeout(release);
    heldUntil = until;
    const wait = until - Date.now();
    if (Number.isFinite(wait) && wait > 0) release = setTimeout(() => hold(0), wait);
    drawAction();
  }

  function showBrain(next) {
    brain = next;
    el.brain.dataset.live = String(brain.live);
    el.brainRole.textContent = brain.live ? lines.role : "";
    el.brainName.textContent = brain.live ? brain.label : "No model connected: demo answers";
    drawLines();
  }

  // ───────────── the action, the microphone and the camera ─────────────

  el.start.addEventListener("click", () => onStart());
  el.end.addEventListener("click", (event) => {
    if (event.detail > 1 || (call === "joining" && performance.now() < armedAt)) return;
    onEnd();
  });
  // A key held down on Start goes on firing after Cancel has taken its place and the focus.
  el.end.addEventListener("keydown", (event) => {
    if (event.repeat) event.preventDefault();
  });

  /** A switch says its state in its label, and wears a tone when the state is one to notice. */
  function showSwitch(button, label, tone) {
    button.textContent = label;
    if (tone) button.dataset.tone = tone;
    else delete button.dataset.tone;
  }
  const showCamera = (on) => showSwitch(el.camera, on ? "Camera on" : "Camera off", on ? "tint" : "");

  /** The microphone's switch and the line under her say what the call says, not what was last pressed. */
  function showMic() {
    muted = call === "live" && Boolean(microphone()?.isMuted);
    showSwitch(el.mic, muted ? "Mic off" : "Mic on", muted ? "caution" : "");
    drawLines();
    if (notices.has("mic")) void listMics();
  }

  /** Whether a press on the microphone's switch is still being carried out: the call takes one at a time. */
  let switching = false;
  el.mic.addEventListener("click", async () => {
    const user = microphone();
    if (!user || switching) return;
    switching = true;
    const mute = !user.isMuted;
    notice("mute", "");
    try {
      await (mute ? user.muteAudio() : user.unmuteAudio());
    } catch {
      const name = personaName();
      const text = mute ? `The microphone couldn't be muted. ${name} can still hear you.` : `The microphone couldn't be turned back on. ${name} can't hear you yet.`;
      if (call === "live") notice("mute", text, "caution", true);
    }
    switching = false;
    showMic();
  });

  el.camera.addEventListener("click", async () => {
    notice("camera", "");
    if (camera.on) camera.stop();
    else {
      try {
        await camera.start();
      } catch (error) {
        if (call === "live") notice("camera", cameraProblem(error), "caution", true);
      }
      // The call may have ended while the browser asked: a camera with no call to look for stays off.
      if (call !== "live") camera.stop();
    }
    showCamera(camera.on);
  });

  // The clock counts down to the end of the call, and stands still when there is none. The last minute is said
  // once, as a notice that stays until the call is over.
  setInterval(() => {
    const ends = endsAt();
    if (!ends) return;
    const left = Math.max(0, Math.round((ends - Date.now()) / 1000));
    write(el.clock, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left`);
    const low = left <= 60;
    if (low && el.clock.dataset.low !== "true") notice("clock", "Less than a minute left in this call.", "caution");
    el.clock.dataset.low = String(low);
  }, 500);

  showStill();
  showPicture();

  return {
    /**
     * The words under her picture change, for a page that learns what it is for once the server has said: a project
     * this server started is one she builds.
     *
     * @param {Lines} next
     */
    relabel(next) {
      lines = next;
      if (brain) showBrain(brain);
      else drawLines();
    },
    setCall(state) {
      const focused = document.activeElement;
      call = state;
      stated = "";
      if (state === "joining") {
        // A new call starts clean: the last try, and every notice that was said once, are behind it.
        armedAt = performance.now() + ARM_MS;
        clearTimeout(release);
        heldUntil = 0;
        for (const [key, shown] of [...notices]) if (shown.once || key === "call") notice(key, "");
      }
      // The parts of the picker are disabled in the page's markup until there is something to answer a press.
      for (const face of el.picker.querySelectorAll('[role="radio"]')) face.disabled = false;
      showPicture();
      awaitPicture();
      draw();
      // The change took away the button the keyboard was on: the focus goes to the one in its place.
      const gone = (control) => control.disabled || control.getClientRects().length === 0;
      if ([el.start, el.end, el.mic, el.camera].includes(focused) && gone(focused)) {
        const heir = state === "joining" || state === "live" ? el.end : el.start;
        if (!gone(heir)) heir.focus();
      }
    },
    status,
    hold,
    showBrain,
    busy(working) {
      el.brain.dataset.state = working ? "working" : "idle";
      el.brainWork.textContent = working ? "at work" : "";
    },
    showPersona(name) {
      el.video.setAttribute("aria-label", `${name}, an AI`);
      draw();
    },
    picked: () => ({ id: faces.picked().dataset.persona, name: pickedName() }),
    caption({ hers, theirs }) {
      if (hers !== "") reply = hers;
      write(el.caption, hers);
      // A reply she has finished leaves her caption and stays as what she said last, until her next one begins.
      write(el.past, hers === "" ? reply : "");
      write(el.heard, theirs);
    },
    speaking(on) {
      el.frame.dataset.speaking = String(on);
    },
    micChanged: showMic,
    reset() {
      camera.stop();
      showCamera(false);
      muted = false;
      showSwitch(el.mic, "Mic on", "");
      clearTimeout(pictureDue);
      late = false;
      el.frame.dataset.speaking = "false";
      el.brain.dataset.state = "idle";
      el.brainWork.textContent = "";
      el.clock.textContent = "";
      el.clock.dataset.low = "false";
      el.caption.textContent = "";
      reply = "";
      el.past.textContent = "";
      el.heard.textContent = "";
      for (const key of ["clock", "camera", "mute"]) notice(key, "");
    },
  };
}
