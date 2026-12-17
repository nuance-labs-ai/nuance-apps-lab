/**
 * Getting her picture and her voice onto the page, and noticing when they
 * never arrive.
 *
 * This looks like it should be two lines in an event handler. It is not, and
 * the reason is worth reading before you simplify it.
 *
 * **`avatar.videoTrack` and `avatar.audioTrack` can both still be null when
 * `avatar-ready` fires.** They can arrive after it. An app
 * that does `avatar.videoTrack?.attach(video)` once, on ready, then quietly
 * does nothing at all: the optional chain skips, no error is raised, and the
 * session runs with an empty `srcObject` and no frames. The person sees a blank
 * square and hears silence while every status line says "Connected".
 *
 * A headless browser tends to have the tracks in time, so a browser test can
 * pass against exactly this bug. That is why the logic lives here, where it can
 * be tested with no browser, no key and no session.
 *
 * The rules that follow from it:
 *
 * - Try on **every** event that could mean a track now exists, not just ready.
 * - Attach each track **at most once**, so trying often is free.
 * - Never let `?.` decide. A track that is not there is a fact to record and
 *   eventually complain about, not something to skip in silence.
 * - If they never arrive, **say so**. A voice app that has quietly failed is
 *   indistinguishable from one that is listening.
 */

/**
 * **This import is here to be a side effect, and it is deliberate.**
 *
 * It adds back the built-ins an iPhone on Safari 16 does not have, chiefly
 * `Promise.withResolvers`, which `@nuancelabs/js-sdk` calls twice while
 * connecting and which Safari did not have until 17.4.
 *
 * It lives in this package, which has nothing to do with Promises, because
 * this is the package every app that opens a session loads.
 *
 * It runs at page load, long before anything opens a session. A dependency
 * nobody imports fixes nothing, so the import has to reach each built bundle.
 */
import "@nuance-app-library/safari-support";

/**
 * How long to wait, **once the session is live**, before admitting her media is
 * not coming.
 *
 * The clock starts when the session is live, not when the app asks, so a
 * queued session is not reported as missing media. The runtime queues
 * sessions, a wait can last minutes, and telling a person in the queue to
 * hang up and start again loses their place in it.
 *
 * **A minute.** The session can be live while her tracks are not there yet,
 * for example while the runtime comes back from a deploy, and that takes
 * longer than a few seconds.
 *
 * **What it costs.** A session that really does come up silent takes a
 * minute to say so. An app that wants a shorter interval passes `timeoutMs`
 * to `createAvatarMedia`, which overrides this in full.
 */
export const MEDIA_TIMEOUT_MS = 60_000;

/**
 * How long a session may wait in the queue before it is finally called a failure.
 *
 * Long, because the queue is a normal condition and not a fault: the SDK has a
 * whole state for it (`ConversationState.Queued`, "nothing is wrong and there
 * is nothing to retry"). Finite, because a page that waits for ever with a
 * cheerful message is its own kind of broken.
 */
export const WAITING_TIMEOUT_MS = 5 * 60_000;

/**
 * The event the SDK sends while a session is queued.
 *
 * `{position, estimatedWaitSeconds, poolSlots, preparing}` — the estimate is
 * smoothed so it never grows, and `preparing` turns true once this session is
 * next and an avatar is being held for it. Worth passing to an app: "third in
 * the queue, about two minutes" is a thing somebody will wait through, and
 * "her voice never arrived" is a thing they will hang up on.
 */
export const QUEUE_EVENT = "queue-changed";

/**
 * Every event that can mean a track now exists.
 *
 * `track` is the only one of the four fired by the track *arriving* rather
 * than by something that happens near it. The other three are Nuance's, kept
 * because they are what apps listen on
 * today and because trying too often costs nothing.
 *
 * **Why `track` exists:** on an adapter with no lifecycle, `avatar-ready`
 * fires when the data channel says the session started, and her audio comes
 * over WebRTC separately — sometimes after it. An app attaching on ready alone
 * reads a null `audioTrack`, attaches nothing, and plays silence for a whole
 * session with every status line green.
 */
export const TRACK_EVENTS = ["track", "avatar-ready", "avatar-connected", "tracks-changed"];

/**
 * How long between tries when a track is on but nothing is playing, growing, so
 * a slow start is not a busy loop.
 */
export const RETRY_MS = Object.freeze([250, 500, 1000, 2000, 4000]);

/**
 * Whether an SDK track is known to have ended.
 *
 * **Known, not assumed.** The SDK exposes the underlying track as
 * `mediaStreamTrack` "when the provider exposes one", so it can be absent — and
 * an absent one is not evidence of anything. Calling that ended would re-attach
 * on a loop forever against a provider that simply does not publish it.
 */
function hasEnded(track) {
  return track?.mediaStreamTrack?.readyState === "ended";
}

/**
 * Is this element actually playing a live track?
 *
 * **Four things, because each can be true while the others are false**, and
 * every one of them is silence in the room:
 *
 * - a stream on the element at all;
 * - that stream carrying a track;
 * - the track being `live` rather than `ended` — a *replaced* track reads
 *   `ended` and goes on sitting there;
 * - the element not paused.
 *
 * **`muted` is reported, not retried on.** A muted element really is silence,
 * so it is named in `why` and warned about. But muting is something a person or
 * the app does on purpose, and re-attaching the track would not undo it —
 * re-attaching is this module's only remedy, so it acts only on what
 * re-attaching can fix. A retry loop against a mute would never end.
 *
 * @param {object} element an `<audio>` or `<video>` element.
 * @returns {{playing: boolean, muted: boolean, why: string}}
 */
export function playingLive(element) {
  const muted = element?.muted === true;
  const stream = element?.srcObject ?? null;
  if (!stream) return { playing: false, muted, why: "nothing is attached to the element" };

  const tracks = [
    ...(typeof stream.getAudioTracks === "function" ? stream.getAudioTracks() : []),
    ...(typeof stream.getVideoTracks === "function" ? stream.getVideoTracks() : []),
  ];
  if (tracks.length === 0) {
    return { playing: false, muted, why: "the stream on the element has no track" };
  }

  if (tracks.every((one) => one.readyState === "ended")) {
    return { playing: false, muted, why: "every track on the element has ended" };
  }

  if (element.paused === true) {
    return { playing: false, muted, why: "the element has a live track and is paused" };
  }

  // Playing, and muted at the same time, is a real failure the app should hear
  // about — but not one more attaching can mend.
  return { playing: true, muted, why: muted ? "the element is playing but muted" : "" };
}

/**
 * @param {object} options
 * @param {() => ({videoTrack: object|null, audioTrack: object|null}|null|undefined)} options.getAvatar
 *   Reads the avatar afresh each time. A getter, not the avatar itself: the
 *   tracks appear on it later, and a captured reference can go stale.
 * @param {object} options.video      The `<video>` element.
 * @param {object} options.audio      The `<audio>` element.
 * @param {(missing: string[], detail?: object) => void} options.onMissing
 *   Called once, with the human-readable names of what is missing: either a
 *   track that never arrived after `timeoutMs`, or one that is on its element
 *   and still not playing after the retries. The second argument carries
   *   `{why, muted, playing}` and a handler that takes one argument simply
   *   ignores it.
 * @param {() => boolean} [options.isConnected]
 *   Whether the session is up yet. Given one, nothing reads the avatar before
 *   it says yes — the throw is avoided rather than caught. Left out, every
 *   call is tried and caught, which is what apps that have no such flag get.
 * @param {(line: string, detail?: object) => void} [options.log]
 *   Where the loud line goes when something throws. Defaults to the console,
 *   the same shape `token-server/src/debug.js` uses, so a test can read it.
 * @param {number} [options.timeoutMs]
 * @param {number[]} [options.retries] the backoff for a track that is on but
 *   not playing, so a test does not have to wait through it.
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 */
export function createAvatarMedia({
  getAvatar,
  video,
  audio,
  onMissing,
  isConnected,
  log = (line, detail) => globalThis.console?.warn?.(line, detail),
  timeoutMs = MEDIA_TIMEOUT_MS,
  waitingTimeoutMs = WAITING_TIMEOUT_MS,
  now = () => Date.now(),
  retries = RETRY_MS,
  setTimeout: setTimer = globalThis.setTimeout,
  clearTimeout: clearTimer = globalThis.clearTimeout,
}) {
  /**
   * **Which track is on each element, not merely that one once was.**
   *
   * A flag that says "something was attached" cannot see a *replaced* track:
   * the element would go on holding the ended one for the rest of the session
   * with every status line saying Connected. Holding the track itself is what
   * makes "is this still the right one?" a question that can be asked.
   */
  const on = { video: null, audio: null };
  const element = { video, audio };
  let timer = null;
  /** Told that a track never arrived (the clock). */
  let warnedMissing = false;
  /**
   * Which elements the playback check has already reported, by name.
   *
   * **One latch per element, not one for the pair.** With a single latch the
   * first report of any kind would hide every later one: her voice reported
   * as muted, and then her picture stopping a minute later never mentioned.
   *
   * At most one report per element per session: a report nobody can act on,
   * repeated, is how an app learns to ignore the channel.
   */
  const warnedAbout = new Set();
  /** When this clock first started, so a wait can be measured and shown. */
  let askedAt = null;
  /**
   * When the session first became live — the moment her tracks could exist.
   *
   * **Read from the avatar, which is the one signal every app already gives
   * us.** `conversation.avatar` throws "Not connected — call connect() first"
   * until the SDK has a delegate, and the delegate is
   * made only once the session is admitted. So a queued session cannot be
   * mistaken for a live one, and no app has to pass anything new.
   */
  let liveSince = null;
  /** The last thing the SDK said about the queue, for an app to show. */
  let place = null;
  /** Whether the window now running began with the session already live. */
  let windowStartedLive = false;
  /** How many whole windows have gone by with no session. */
  let waitedWindows = 0;
  /** How many times a track was swapped in under one that was already there. */
  let replacements = 0;
  /** What threw last, in the words of what we were doing at the time. */
  let threw = null;

  /**
   * Do something that belongs to somebody else, and come back either way.
   *
   * **A throw in here ends a session that was otherwise fine.** Every call this
   * module makes outward — reading the avatar, attaching a track, telling the
   * app — runs inside a handler the SDK called us from, or inside a timer. A
   * throw in either place does not reach the app's `try`; it reaches the top of
   * the stack. `getAvatar()` throws `Not connected` during a reconnect, for
   * one, and a throw that escapes a change handler takes the whole session
   * with it. The avatar not being readable for a moment is an ordinary thing
   * that should cost one retry, not the call.
   *
   * Swallowed is not the same as hidden: whatever went wrong is kept in `threw`
   * and reaches the app as the `why` it is eventually told.
   */
  function withoutThrowing(doing, fn) {
    try {
      return fn();
    } catch (error) {
      const line = `${doing} failed: ${error?.message ?? String(error)}`;
      /*
       * **Logged at once, not when the clock runs out.** `onMissing` is the
       * other end of a watchdog: it fires once the clock runs out, and if the
       * track turns up in the meantime it never fires at all. So a throw that
       * was survived would otherwise leave no trace anywhere.
       *
       * Only when it changes, though. The backoff can run five times against
       * one broken avatar, and five identical lines is how a log stops being
       * read.
       */
      if (line !== threw) log(`[avatar-media] ${line}`, { doing });
      threw = line;
      return undefined;
    }
  }

  /** Tell the app, without letting its own handler throw back into ours. */
  function tell(names, detail) {
    withoutThrowing("telling the app what is missing", () =>
      detail === undefined ? onMissing(names) : onMissing(names, detail),
    );
  }

  function stopWatching() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  /**
   * Put this track on its element, unless the same live one is already there.
   *
   * Three cases:
   *
   * - **nothing on it** → attach;
   * - **a different track on it** → attach: the track was replaced;
   * - **the same track, now ended** → attach again, because a provider that
   *   revived it should play, and if it does not, `playingLive` says so.
   *
   * The same live track is left alone, which is what keeps trying often free.
   */
  function put(kind, track) {
    if (!track) return false;
    if (on[kind] === track && !hasEnded(track)) return true;

    /*
     * **One track failing must not take the other down with it.** Her picture
     * and her voice are attached one after the other, and on a voice-only
     * backend the voice is the whole session. So each attach is caught where it
     * happens rather than around the pair.
     */
    const done = withoutThrowing(`attaching ${kind === "video" ? "her picture" : "her voice"}`, () => {
      track.attach(element[kind]);
      return true;
    });
    // Not recorded as on, so the next event tries this track again.
    if (!done) return false;

    if (on[kind] && on[kind] !== track) replacements += 1;
    on[kind] = track;
    return true;
  }

  /**
   * Attach whatever is available now. Safe to call as often as you like.
   * @returns {boolean} whether both tracks are attached.
   */
  function attach() {
    /*
     * **Ask first, when the app can tell us.** Catching the throw keeps the
     * session alive, but not throwing at all is better: some SDKs count their
     * own thrown errors, and a caught one still reads as a fault to anybody
     * watching the console. Before connect there is nothing to read anyway.
     *
     * Optional, because most apps have no such flag to hand — and for them the
     * catch below is the whole protection, which is why it is not conditional
     * on this.
     */
    if (isConnected) {
      const up = withoutThrowing("asking whether the session is connected", () => isConnected());
      // Only when it actually said no. A throw already wrote its own reason.
      if (up === false) threw = "the session was not connected yet";
      if (!up) return false;
    }

    // `Not connected` during a reconnect is the throw this guards against.
    const avatar = withoutThrowing("reading the avatar", () => getAvatar());
    if (!avatar) return false;
    /*
     * **Reading it at all means the session is live.** The avatar throws until
     * the SDK has a delegate, which it is given only once the session is
     * admitted — so getting one here is the moment the queue ended, and the
     * waiting state must stop saying otherwise even if no clock has gone off
     * since.
     */
    if (liveSince === null) liveSince = now();

    put("video", avatar.videoTrack);
    put("audio", avatar.audioTrack);

    if (on.video && on.audio) {
      stopWatching();
      return true;
    }
    return false;
  }

  /**
   * Is the session live — admitted, in the room, with the agent present?
   *
   * The avatar is the test. It throws "Not connected" until the SDK has a
   * delegate, which it is given only once the session is admitted, so this is
   * false for every second a session spends in the queue and true from the
   * moment it is not.
   */
  function isLive() {
    if (liveSince !== null) return true;
    const avatar = withoutThrowing("reading the avatar", () => getAvatar());
    if (!avatar) return false;
    liveSince = now();
    return true;
  }

  /** What is missing, in the words the app shows somebody. */
  function whatIsMissing() {
    return [!on.video && "her picture", !on.audio && "her voice"].filter(Boolean);
  }

  /**
   * Start the clock. Does nothing if it is already running or already done.
   *
   * **The clock measures the time since the session went live.** A session
   * can be queued for minutes, which under load is the ordinary case, and a
   * queued session is not one whose media failed: advice to hang up and start
   * again would cost the person their place in the line.
   *
   * So when it goes off, it asks what is actually true: if the session is not
   * live yet, nothing is wrong and nothing is missing — it is waiting, and it
   * says so through `waiting` and looks again. Her tracks get the full
   * `timeoutMs` once she is live.
   */
  /**
   * A timer that never keeps a Node process alive on its own. In a browser
   * `setTimeout` answers a number and this changes nothing; in Node, the
   * five-minute waiting clock armed by `listenTo` would otherwise hold the
   * process open for the full five minutes.
   */
  function arm(fn, ms) {
    const handle = setTimer(fn, ms);
    handle?.unref?.();
    return handle;
  }

  function watch() {
    // Once said, not said again: a later event must not restart the clock and repeat it.
    if (timer !== null || warnedMissing || (on.video && on.audio)) return;
    if (askedAt === null) askedAt = now();
    windowStartedLive = isLive();
    timer = arm(onTheClock, timeoutMs);
  }

  function onTheClock() {
    timer = null;
    if (on.video && on.audio) return;

    if (!isLive()) {
      waitedWindows += 1;
      /*
       * **Counted in windows rather than milliseconds.** The decision must not
       * depend on a wall clock: with an injected timer, arithmetic on
       * `Date.now()` says no time has passed however many times the clock goes
       * off. Elapsed seconds are still read from the clock for `waiting`, which
       * is a thing to show rather than a thing to decide on.
       */
      if (waitedWindows * timeoutMs < waitingTimeoutMs) {
        // Still in the queue. Look again rather than say anything.
        timer = arm(onTheClock, timeoutMs);
        return;
      }
      /*
       * **An outer bound, because waiting for ever is its own failure.** Said
       * as a wait rather than as missing media, so an app does not tell
       * somebody her voice did not arrive when the truth is she was never
       * given a place.
       */
      warnedMissing = true;
      return tell(whatIsMissing(), {
        /*
         * **The wait AND what threw.** "Never got a place" and "never got a
         * place, and reading the avatar threw" send somebody looking in two
         * different places, and the second is the one that finds a bug.
         */
        why:
          `no session after ${Math.round((waitedWindows * timeoutMs) / 1000)}s of waiting` +
          `${place?.position ? `, last place in the queue ${place.position}` : ""}` +
          `${threw ? ` (${threw})` : ""}`,
        muted: false,
        playing: false,
      });
    }

    /*
     * She has only just become live, part way through a window that was
     * measuring the queue. Her tracks get a whole window of their own, so the
     * check is as strict for a session that queued as for one that did not.
     */
    if (!windowStartedLive) {
      windowStartedLive = true;
      timer = arm(onTheClock, timeoutMs);
      return;
    }

    warnedMissing = true;
    /*
     * If the reason they are missing is that something threw, say so. "Her
     * voice never arrived" and "her voice never arrived because the avatar
     * could not be read" send somebody looking in different places.
     */
    tell(whatIsMissing(), threw ? { why: threw, muted: false, playing: false } : undefined);
  }

  // ───────────── attached, and actually playing, are different things ─────────

  /** The growing retry, for a track that is on an element but not playing. */
  let retryTimer = null;
  let tries = 0;
  let gaveUp = false;

  function stopRetrying() {
    if (retryTimer === null) return;
    clearTimer(retryTimer);
    retryTimer = null;
  }

  /**
   * Every element that has a track on it and is not playing it, picture first.
   *
   * Only elements with a track are asked. A track that has not arrived is the
   * other clock's business — `watch()` — and asking here would make a voice-only
   * backend, where there is no picture by design, report a fault every session.
   *
   * **Both are asked, every time.** Stopping at the first problem would let a
   * paused picture hide a silent voice, and the voice is the one that matters.
   *
   * **A muted `<video>` is not a problem.** Her voice comes from the `<audio>`
   * element, and a page mutes the `<video>` on purpose so autoplay is allowed.
   */
  function whatIsNotPlaying() {
    const problems = [];
    for (const [kind, name] of [["video", "her picture"], ["audio", "her voice"]]) {
      if (!on[kind]) continue;
      // A check that throws is not an answer of "fine": it is one more way to
      // be silent, with a reason already written down.
      const state = withoutThrowing(`checking ${name} is playing`, () => playingLive(element[kind])) ?? {
        playing: false,
        muted: false,
        why: threw,
      };
      const muted = kind === "audio" && state.muted;
      if (!state.playing || muted) problems.push({ name, ...state, muted });
    }
    return problems;
  }

  /**
   * Is any of this worth saying, and mark it said.
   *
   * True when at least one of these elements has not been complained about
   * before. The report that follows names everything wrong right now, so the
   * app gets the whole picture rather than a fragment — and every element in
   * it is marked, so nothing is said twice.
   *
   * @param {string[]} names
   */
  function sayItOnce(names) {
    const fresh = names.some((name) => !warnedAbout.has(name));
    for (const name of names) warnedAbout.add(name);
    return fresh;
  }

  /**
   * Attach, then check it took — and keep checking until it has.
   *
   * **`attach()` returning true does not mean anything is playing.** It means
   * both tracks were put on their elements. The element can hold nothing, hold
   * a stream with no track, hold an ended track, or be paused: four different
   * ways to be silent that `attach()` cannot tell apart.
   *
   * Not playing yet is ordinary at first, so this retries on a growing delay
   * before saying anything. When the delays run out the app is told once,
   * through `onMissing`, with the reason as a second argument that a
   * one-argument handler simply ignores.
   *
   * @returns {{playing: boolean, muted: boolean, why: string}}
   */
  function verify() {
    attach();
    const problems = whatIsNotPlaying();

    if (problems.length === 0) {
      stopRetrying();
      tries = 0;
      return { playing: true, muted: false, why: "" };
    }

    const names = problems.map((one) => one.name);
    const why = problems.map((one) => one.why).join("; ");
    const notPlaying = problems.filter((one) => !one.playing);

    /*
     * **A mute is not retried on.** It is a real failure and it is reported,
     * but re-attaching cannot undo it — see `playingLive`. So it is said once
     * and the backoff is left out of it. Only when a mute is the whole story:
     * an element that is not playing at all is retried first.
     */
    // Each element's own state, so a report with several names says which is which.
    const elements = problems.map(({ name, playing, muted, why: reason }) => ({ name, playing, muted, why: reason }));
    if (notPlaying.length === 0) {
      stopRetrying();
      if (sayItOnce(names)) tell(names, { why, muted: true, playing: true, elements });
      return { playing: true, muted: true, why };
    }
    // `muted` describes the elements that are not playing, not a muted one beside them.
    const wrong = { name: names, why, muted: notPlaying.some((one) => one.muted), elements };

    if (retryTimer === null && !gaveUp) {
      if (tries >= retries.length) {
        gaveUp = true;
        if (sayItOnce(wrong.name)) {
          tell(wrong.name, { why: wrong.why, muted: wrong.muted, playing: false, elements: wrong.elements });
        }
      } else {
        const wait = retries[tries];
        tries += 1;
        retryTimer = arm(() => {
          retryTimer = null;
          // A timer's throw has no caller to catch it either.
          withoutThrowing("checking her media again", () => verify());
        }, wait);
      }
    }

    return { playing: false, muted: wrong.muted, why: wrong.why };
  }

  /** Forget everything, so the next session attaches again from scratch. */
  function reset() {
    stopWatching();
    stopRetrying();
    warnedMissing = false;
    warnedAbout.clear();
    tries = 0;
    gaveUp = false;
    replacements = 0;
    threw = null;
    // A new session queues on its own account and goes live on its own account.
    askedAt = null;
    liveSince = null;
    place = null;
    windowStartedLive = false;
    waitedWindows = 0;
    on.video = null;
    on.audio = null;
    video.srcObject = null;
    audio.srcObject = null;
  }

  /**
   * Attach whenever the conversation says a track might exist, for as long as
   * the session lasts.
   *
   * ```js
   * const stop = media.listenTo(conversation);
   * ```
   *
   * **An app does not have to know which events mean "a track may have turned
   * up".** Getting that list wrong is invisible until somebody says they
   * heard nothing.
   *
   * Starts the clock as well, so a track that never comes is still complained
   * about. Hands back the unsubscribe; it is safe never to call it, since the
   * conversation's listeners go when the conversation does.
   *
   * @param {{onChange: (fn: Function) => Function}} conversation
   * @returns {() => void} stop listening.
   */
  function listenTo(conversation) {
    if (typeof conversation?.onChange !== "function") return () => {};
    /*
     * **Two facts gate the checks, and neither is a track event.**
     *
     * - The clock starts at "connected". A track event can arrive while the
     *   call is still queued, and a queue wait can be longer than the clock:
     *   started then, it would tell people her voice never arrived before their
     *   call had begun. A conversation already connected, or one that says its
     *   avatar is ready, counts as connected.
     * - Playback is checked from avatar-ready on. The SDK keeps her audio muted
     *   until it marks her ready, so a check before then reads its own mute as
     *   a fault.
     *
     * Attaching is not gated: whatever has arrived goes on its element at once.
     */
    const state = withoutThrowing("reading the conversation's state", () => conversation.state);
    /*
     * **A conversation with no lifecycle is not gated.** An adapter with no
     * lifecycle has no `state` and sends no `state-changed`, and `avatar-ready`
     * may never come. For it, any track event starts both checks. A
     * conversation is known to have a lifecycle once it shows a `state` or
     * sends a `state-changed`.
     */
    let stateful = typeof state === "string";
    let live = state === "connected";
    // avatar-ready is sent once per session: a late subscriber reads it here.
    // The avatar getter throws before connect, hence only when live.
    const readReady = () => withoutThrowing("reading whether she is ready", () => conversation.avatar?.isReady) === true;
    let ready = live && readReady();
    const off = conversation.onChange((event) => {
      const type = event?.type;
      /*
       * **The queue is news, not noise.** It is the one event that says why
       * nothing has arrived yet, and an app that can show "third in line,
       * about two minutes" keeps somebody who would otherwise hang up.
       */
      if (type === QUEUE_EVENT) {
        place = {
          position: typeof event.position === "number" ? event.position : null,
          estimatedWaitSeconds:
            typeof event.estimatedWaitSeconds === "number" ? event.estimatedWaitSeconds : null,
          preparing: event.preparing === true,
        };
        return;
      }
      if (type === "state-changed") {
        stateful = true;
        live = event.state === "connected";
        if (!live) {
          // An outage or an end is not a missing track: the clock waits for the call to be back.
          stopWatching();
          stopRetrying();
          return;
        }
        ready = ready || readReady();
      } else if (!TRACK_EVENTS.includes(type)) {
        return;
      } else if (!stateful) {
        live = true;
        ready = true;
      }
      if (type === "avatar-ready") {
        ready = true;
        live = true;
      }
      /*
       * **This function is the SDK's, not ours.** It is called from inside the
       * SDK's own event dispatch, where a throw does not reach the app — it
       * ends the session. Everything below already catches its own, and this is
       * the belt to that pair of braces: nothing leaves here but a return.
       */
      /*
       * **An event is new evidence, so having given up is never final.** A
       * track that arrives after the backoff ran out — which is the case this
       * module exists for — must not be ignored by the very event that says it
       * is here. Running out of tries is about the timer, not the session.
       */
      gaveUp = false;
      tries = 0;
      withoutThrowing("attaching after a track event", () => {
        attach();
        if (live) watch();
        if (live && ready) verify();
      });
    });
    // Subscribed to a call already under way: no event may come, so act now.
    if (live) {
      withoutThrowing("attaching at subscribe", () => {
        attach();
        watch();
        if (ready) verify();
      });
    }
    return typeof off === "function" ? off : () => {};
  }

  return {
    attach,
    watch,
    verify,
    listenTo,
    reset,
    /** Whether the person has been told her media never arrived. */
    get warned() {
      return warnedMissing || warnedAbout.size > 0;
    },

    /**
     * Whether this session is still waiting in the queue, and what to show.
     *
     * `waiting` is true from the moment the clock starts until the session is
     * live. `seconds` is how long it has been, so an app can say something that
     * grows rather than a spinner that says nothing. `position`,
     * `estimatedWaitSeconds` and `preparing` are the SDK's own, when the
     * conversation emits `queue-changed` and this module was given it through
     * `listenTo`; null when it has said nothing yet.
     *
     * An app that shows this instead of a failure keeps the player — and their
     * place in the line, which hanging up throws away.
     */
    get waiting() {
      const live = liveSince !== null;
      return {
        waiting: askedAt !== null && !live,
        seconds: askedAt === null ? 0 : Math.round((now() - askedAt) / 1000),
        position: place?.position ?? null,
        estimatedWaitSeconds: place?.estimatedWaitSeconds ?? null,
        preparing: place?.preparing ?? false,
      };
    },
    /** Whether each element has a track on it. Not whether it is playing. */
    get attached() {
      return { video: Boolean(on.video), audio: Boolean(on.audio) };
    },

    /**
     * Whether each element is **really playing a live track**, read now.
     *
     * ## Why this is not `attached`, and why apps should announce off this one
     *
     * **"Attached" is a true statement that is not the one anybody wants.** A
     * track is on the element: that is all it means, and it is still worth
     * knowing. But an attached track can be silent: the attach was attempted,
     * the flag was set, and nothing asked whether a sound came out.
     *
     * So an app that is reporting to a person, or writing the line a run is
     * judged on, reads this. It asks the element the four questions
     * `playingLive` asks — is anything attached, does the stream carry a track,
     * is that track live rather than ended, is the element not paused — and
     * answers false while any of them is no. A muted `<audio>` is not playing
     * either, because the person hears nothing, which is the whole question. A
     * muted `<video>` is: a page mutes it on purpose, and her voice is the `<audio>`.
     *
     * **What it still cannot tell you is whether there is sound in the track.**
     * A live, playing, unmuted element carrying silence reads true here. That
     * needs the energy on the track, which is a measurement the app makes with
     * Web Audio and not something this module can answer.
     */
    get playing() {
      const answer = { video: false, audio: false };
      for (const kind of ["video", "audio"]) {
        if (!on[kind]) continue;
        const state = withoutThrowing(`checking her ${kind} is playing`, () => playingLive(element[kind]));
        // A muted <video> is how a page keeps autoplay allowed; her voice is the <audio>.
        answer[kind] = state?.playing === true && (kind === "video" || state?.muted !== true);
      }
      return answer;
    },
    /** How many times a track was swapped in under one already there. */
    get replacements() {
      return replacements;
    },
  };
}
