/**
 * Starting and stopping a session from a headless driver, safely.
 *
 * **An app's session button is a toggle.** It offers "Stop" while a session
 * is up and "Start" when none is, and a click means whichever the page is
 * currently showing. A driver that clicks it on the way out, without looking,
 * therefore does one of two completely different things: it ends the session,
 * or it *opens a new one*.
 *
 * The second is the expensive one. The account holds one conversation at a
 * time, so a harness that opens a session while tidying up holds that one after
 * it has moved on — and the next booking fails with a 409 from a session nobody
 * is in. The failure lands on whatever runs next, and looks like its fault.
 *
 * **The rule, in one sentence: never press the toggle on a page that is not
 * live, because that opens a session.**
 *
 * ## What this package is
 *
 * The one copy of that rule: `stateFrom`, `isLive` and `stopIfLive` read the
 * page and stop a session only when one is up, and `startOrFail` starts one
 * and gives up as soon as the start has failed.
 *
 * ## Reading the state
 *
 * **Test that the session has not ended. Never test that it is connected.** The
 * tempting check is "stop it if the page says it is connected", and it fails in
 * the worse direction: a status line is prose for whoever is watching, not a
 * state machine, and a live session moves through "Connecting…",
 * "Connected.", "Session connecting." and whatever an app adds next. A check
 * demanding the word "connected" skips the stop whenever another line happens
 * to be showing, and leaves live exactly the session it meant to give back.
 *
 * So the state comes from the button, which has few values and is set by the
 * same code that opens and closes the session:
 *
 *   1. `data-state` when the app sets one. Apps should: it is unambiguous.
 *   2. Otherwise the label, where **"stop" is matched as a word** rather than
 *      as the whole label: a button may say "Stop the survey" and "Start the
 *      survey", and an exact match reads a live session as unrecognisable.
 *
 * Anything not recognisably live is left alone, "unknown" included. A click
 * that *might* open a session is worse than a session left to time out: the
 * next booking pays for the first, and only this run pays for the second.
 *
 * No imports and no browser: it talks to the page through the page, so it runs
 * against a stand-in with no key, no network and no session.
 */

/** Button states in which a click ends something rather than starting it. */
const RUNNING = new Set(["live", "connecting"]);

/** Every app's session button, for a caller that does not name one. */
export const DEFAULT_BUTTON = "#toggle,#start";

/** Where an app usually says what it is doing, in prose. */
export const DEFAULT_STATUS = "#status";

/** How long a page gets to react to the click before it is judged on state. */
export const ARM_AFTER_MS = 5_000;

/**
 * What the page is doing, from whatever the button is willing to say.
 *
 * Pure, so the whole decision can be made without a page at all. A
 * `data-state` the set does not recognise falls through to the label rather
 * than being trusted.
 *
 * @param {{dataState?: string|null, label?: string}|null} shown
 * @returns {"idle"|"connecting"|"live"|"unknown"}
 */
export function stateFrom(shown) {
  if (!shown) return "unknown";

  const said = shown.dataState;
  if (said && (RUNNING.has(said) || said === "idle")) return said;

  // No `data-state`: an app that has not been taught to say. A button offering
  // "Stop" is a button with something to stop, whatever else the label carries
  // around it.
  const label = String(shown.label ?? "").trim();
  if (/\bstop\b/i.test(label)) return "live";
  if (label === "") return "unknown";
  return "idle";
}

/**
 * Read the session button, through the page.
 *
 * `disabled` is carried as well as the two fields `stateFrom` reads. It is not
 * part of the state — a disabled button is not a session — but it is how
 * `startOrFail` tells "still starting" from "started and failed", because an
 * app that has not been taught `data-state` says "Start" throughout its own
 * connect.
 *
 * @param {object} page anything with `evaluate`
 * @param {string} button a selector
 */
async function readButton(page, button) {
  return page
    .evaluate((selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      return {
        dataState: element.getAttribute("data-state"),
        label: (element.textContent ?? "").trim(),
        disabled: Boolean(element.disabled),
      };
    }, button)
    .catch(() => null);
}

/** Whatever the page is telling the person, for an error message. */
async function readStatus(page, status) {
  return page
    .evaluate((selector) => (document.querySelector(selector)?.textContent ?? "").trim(), status)
    .catch(() => "");
}

/**
 * Is a session up right now?
 *
 * @param {object} page a Playwright or Puppeteer page
 * @param {object} [options]
 * @param {string} [options.button] the session button's selector
 * @returns {Promise<boolean>} true only when there is definitely something to stop
 */
export async function isLive(page, { button = DEFAULT_BUTTON } = {}) {
  return RUNNING.has(stateFrom(await readButton(page, button)));
}

/**
 * End the session, if there is one to end.
 *
 * @param {object} page a Playwright or Puppeteer page
 * @param {object} [options]
 * @param {string} [options.button] the session button's selector
 * @param {(line: string) => void} [options.say] where to report what it did
 * @returns {Promise<boolean>} whether it clicked
 */
export async function stopIfLive(page, { button = DEFAULT_BUTTON, say = () => {} } = {}) {
  const state = stateFrom(await readButton(page, button));

  if (!RUNNING.has(state)) {
    say(`no session to end (${state}); leaving ${button} alone`);
    return false;
  }

  await page.click(button);
  say(`session was ${state}; ended it`);
  return true;
}

/**
 * Start a session, and give up the moment the start has failed.
 *
 * **It clicks once.** Never twice, and never "to retry": the second press is
 * the one that opens a session on a page that is not live, which is the whole
 * hazard this package exists for.
 *
 * Failure is read from the page putting itself back: the button enabled again,
 * offering Start, with no session. The alternative — waiting out the budget —
 * spends the account's one conversation on something that already finished
 * failing: minutes of waiting on a start that died in seconds.
 *
 * `armAfterMs` keeps the first instants honest. Before the click is processed,
 * a button still reading "Start" looks exactly like failure; and an app that
 * sets no `data-state` reads as "idle" for its whole connect, so waiting only
 * for a *reaction* is not enough either. Either signal arms it: the page
 * visibly reacting, or enough time passing that an enabled, idle, session-less
 * button cannot be a start in progress.
 *
 * @param {object} page a Playwright or Puppeteer page
 * @param {object} [options]
 * @param {string} [options.button] the session button's selector
 * @param {string} [options.status] where the page says what it is doing
 * @param {() => Promise<boolean>} [options.started] is the session really up?
 *   The default believes the button. An app with a better signal — her video
 *   carrying frames — should pass one, because a page can say it is connected
 *   and show a blank square.
 * @param {number} [options.timeoutMs] the longest to wait for a session
 * @param {number} [options.pollMs] how often to look
 * @param {number} [options.armAfterMs] grace before an idle button means failure
 * @param {(line: string) => void} [options.say] where to report what it did
 * @returns {Promise<void>} resolves once the session is up; throws if not
 */
export async function startOrFail(
  page,
  {
    button = DEFAULT_BUTTON,
    status = DEFAULT_STATUS,
    started = null,
    timeoutMs = 120_000,
    pollMs = 1_000,
    armAfterMs = ARM_AFTER_MS,
    say = () => {},
  } = {},
) {
  await page.click(button);
  say(`pressed ${button} once`);

  const clickedAt = Date.now();
  const deadline = clickedAt + timeoutMs;

  for (;;) {
    const shown = await readButton(page, button);
    const state = stateFrom(shown);

    // Up, by whichever test the caller trusts.
    const up = started ? await started() : RUNNING.has(state) && state !== "connecting";
    if (up) {
      say(`session is live after ${((Date.now() - clickedAt) / 1000).toFixed(0)}s`);
      return;
    }

    // Armed by the page reacting, or by time passing. Either will do; relying
    // on the reaction alone misses a start that fails faster than one poll.
    const reacted = shown?.disabled === true || RUNNING.has(state);
    const armed = reacted || Date.now() - clickedAt >= armAfterMs;

    if (armed && state === "idle" && shown?.disabled === false) {
      const said = await readStatus(page, status);
      throw new Error(
        `the start failed after ${((Date.now() - clickedAt) / 1000).toFixed(0)}s and the page is ` +
          `back on Start. It says: "${said}"`,
      );
    }

    if (Date.now() >= deadline) {
      const said = await readStatus(page, status);
      throw new Error(`the session never opened within ${timeoutMs / 1000}s. The page says: "${said}"`);
    }

    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * How many frames of the **user's** camera reached the session.
 *
 * **Not every picture in a session is the user's.** A session sends the model
 * a reference photograph of her own avatar, whose text begins "This picture is
 * you. It is how you look to the person you are talking with". It arrives like
 * any other fragment, with `has_image: true`, and its role is `system`.
 *
 * A driver that totals pictures therefore reports camera frames in a run
 * where the camera was never on, and that count is the thing a voice-only
 * run is *failed* on. So the mistake does not merely miscount: it invents a
 * privacy incident, and after one false alarm the next real one reads as the
 * same thing. That is the failure worth preventing.
 *
 * **The rule: count every picture except the ones from a role known not to be
 * the user.** Those are `system` (her avatar reference photograph), and
 * `assistant` and `agent` (anything she sends). Everything else counts,
 * including a picture whose role is missing or a word nobody here has seen.
 *
 * It is written that way round deliberately. Counting only `role === "user"`
 * reads as the careful choice and is the dangerous one: a runtime that sends a
 * frame without a role, or calls it something new, would be counted as zero —
 * so a voice-only run would pass while the camera was streaming, which is the
 * failure that matters. The safe mistake is to over-report a camera; missing
 * one is the mistake that costs somebody their privacy.
 *
 * It is here rather than in each driver so there is one copy of it.
 *
 * **A fragment that arrives in parts is one frame.** Transcript fragments are
 * streamed and the pieces of an utterance share an id, so counting fragments
 * counts the same picture several times. Ids are counted once; a fragment with
 * no id at all is counted on its own, because the safe mistake here is to
 * over-report a camera and never to miss one.
 *
 * It takes the shapes a driver already has: raw `transcript.fragment`
 * payloads, the same payloads wrapped in `{payload}`, and the records a
 * `/debug` log keeps, which flatten `has_image` to `hasImage`.
 *
 * @param {Array<object>} events anything the driver collected, in any order.
 * @returns {number} distinct frames from the user's camera.
 */
/**
 * Roles a picture can carry that are known not to be the user's camera.
 *
 * `system` is her avatar reference photograph, whose text begins "This picture
 * is you". `assistant` and `agent` are the two names a runtime gives her own
 * turns. **Nothing else belongs here**: a role is excluded only once it is
 * known whose it is, because every name left out of this set is
 * counted, and counting one too many is the mistake this is willing to make.
 */
const NOT_THE_USER = new Set(["system", "assistant", "agent"]);

export function userFrameCount(events) {
  if (!Array.isArray(events)) return 0;

  const counted = new Set();
  let unidentified = 0;

  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const payload = event.payload ?? event;
    if (!payload || typeof payload !== "object") continue;

    // `has_image` on the wire, `hasImage` once a debug log has been through it.
    const picture = payload.has_image === true || payload.hasImage === true;
    if (!picture) continue;

    // The role can be on either the record or the payload inside it. Anything
    // not known to be somebody else is counted — see NOT_THE_USER.
    const role = String(event.role ?? payload.role ?? "").toLowerCase();
    if (NOT_THE_USER.has(role)) continue;

    const id = payload.id ?? payload.fragment_id ?? payload.utterance_id ?? event.id ?? null;
    if (id === null || id === undefined || id === "") unidentified += 1;
    else counted.add(String(id));
  }

  return counted.size + unidentified;
}
