/**
 * Typing a turn to your AI persona, instead of speaking one.
 *
 * This is what lets an app be driven with no microphone — a headless run, a
 * machine with no audio, or anyone checking a flow without talking out loud.
 *
 * **The ids are the contract**: an app's play script drives
 * `#say-text` and `#say-send` by name, and waits for each to stop being
 * `disabled`. They are rendered here so there is one place they are spelled.
 *
 * **`sendText` is not in the SDK's published types.** Like the tool API it is
 * there at run time and undeclared, so the box checks for it rather than
 * assuming it, and stays shut when a session cannot take a typed turn.
 *
 * **It brings the one CSS rule it cannot do without.** The `hidden` attribute
 * is only `display: none` by way of the browser's own stylesheet, so an app rule
 * as ordinary as `#say { display: flex }` puts the box on screen before there is
 * a session. The box adds that rule itself rather than asking each app to
 * remember it.
 *
 * No Nuance import and no framework: it takes a function that hands back the
 * live conversation, so it can be tested with a stand-in and no browser.
 */

/** What the box is called, everywhere. Changing these breaks the drivers. */
export const SAY_IDS = { form: "say", text: "say-text", send: "say-send" };

/** The id of the one `<style>` the box adds, so it is only ever added once. */
export const SAY_STYLE_ID = "say-box-style";

/**
 * The one rule the box cannot do without.
 *
 * The `hidden` attribute is not a browser feature so much as a line in the
 * browser's own stylesheet, and the weakest line there loses to any rule an app
 * writes. `#say { display: flex }` in an app's CSS is enough to put the box on
 * screen before there is a session to type into. `!important` on an id
 * selector is the only form of this rule
 * no ordinary app rule can outrank, and it costs an app nothing: it applies
 * only while the box is hidden.
 */
export const SAY_BOX_STYLES = `#${SAY_IDS.form}[hidden] { display: none !important; }`;

/**
 * Put that rule in the document, once, however many boxes are made.
 *
 * The package carries no CSS file on purpose: an app that imports the box gets
 * the rule by importing the box, with no second step to forget. Exported as
 * well, for an app whose policy forbids an injected `<style>`.
 */
function ensureStyles() {
  const head = globalThis.document?.head;
  // No head is not an error. A stand-in document in a test has no need of one,
  // and the rest of the box works without it.
  if (!head || head.querySelector?.(`#${SAY_STYLE_ID}`)) return;

  const style = document.createElement("style");
  style.id = SAY_STYLE_ID;
  style.textContent = SAY_BOX_STYLES;
  head.append(style);
}

/**
 * Put a typed-turn box in `container`.
 *
 * @param {object} options
 * @param {Element} options.container where the form goes
 * @param {() => object|null} options.getConversation the live conversation, or null
 * @param {(text: string) => void} [options.onSent] a turn went to her
 * @param {(why: string) => void} [options.onProblem] it did not
 * @param {string} [options.placeholder]
 * @param {string} [options.ariaLabel] what a screen reader calls the field
 * @param {string} [options.sendLabel]
 * @param {string} [options.sendClass] a class for the button, for the app's own look
 * @returns {{element: Element, open: () => boolean, close: () => void,
 *   available: () => boolean, send: (text: string) => Promise<boolean>}}
 */
export function createSayBox({
  container,
  getConversation,
  onSent,
  onProblem,
  placeholder = "type a turn to your AI persona",
  ariaLabel = "Type a turn to your AI persona",
  sendLabel = "send",
  sendClass = "",
}) {
  ensureStyles();

  const form = document.createElement("form");
  form.id = SAY_IDS.form;
  form.autocomplete = "off";
  // Shut until a session exists, and shut again when it ends. A box you can
  // type into with nowhere to send it is worse than no box.
  form.hidden = true;

  const text = document.createElement("input");
  text.id = SAY_IDS.text;
  text.placeholder = placeholder;
  // A placeholder is an accessible name only until somebody types, and then the
  // field has none at all. The label is what a screen reader reads either way.
  text.setAttribute("aria-label", ariaLabel);
  text.disabled = true;

  const send = document.createElement("button");
  send.id = SAY_IDS.send;
  send.type = "submit";
  if (sendClass) send.className = sendClass;
  send.textContent = sendLabel;
  send.disabled = true;

  form.append(text, send);
  container.append(form);

  /**
   * Whether this session can take a typed turn at all.
   *
   * **Ask the conversation, and only fall back to looking for the method.**
   * Every backend has a `sendText` method, so "the method is there" answers
   * yes on a session that will refuse every typed turn it is given. The
   * question a page actually needs answered is `canSendText()`, which the
   * conversation offers: without it the box would open, take somebody's
   * sentence, and drop it.
   *
   * The method check stays as the fallback, for a conversation from an older
   * build of the backend package that has `sendText` and no way to be asked.
   * Reading the backend's NAME instead would get that case wrong in the other
   * direction, which is why no name appears here.
   *
   * This is the one place that decides whether the box is on screen.
   */
  const available = () => {
    const conversation = getConversation();
    if (!conversation) return false;
    if (typeof conversation.canSendText === "function") return conversation.canSendText() === true;
    return typeof conversation.sendText === "function";
  };

  /**
   * Send one typed turn.
   *
   * @returns {Promise<boolean>} whether it went
   */
  async function sendTurn(said) {
    const typed = String(said ?? "").trim();
    // Nothing typed is not a problem to report: somebody pressed enter on an
    // empty box, which happens constantly and means nothing.
    if (typed === "") return false;

    // The same question `open()` asks, so the box cannot send a turn it would
    // not have opened for — a session that stops taking typed turns mid-way
    // leaves a box already on screen, and this is where that is caught.
    const conversation = getConversation();
    if (!available()) {
      onProblem?.("this session cannot take a typed turn");
      return false;
    }

    try {
      await conversation.sendText(typed);
      onSent?.(typed);
      return true;
    } catch (error) {
      onProblem?.(`that turn did not send: ${error?.message ?? error}`);
      return false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const typed = text.value;
    // Cleared first: a slow send must not let the same turn be sent twice.
    text.value = "";
    await sendTurn(typed);
  });

  return {
    element: form,

    /**
     * Show it, if this session can take a turn.
     *
     * @returns {boolean} whether the box opened
     */
    open() {
      if (!available()) {
        onProblem?.("this session cannot take a typed turn");
        return false;
      }
      form.hidden = false;
      text.disabled = false;
      send.disabled = false;
      return true;
    },

    /** Hide it and empty it. */
    close() {
      form.hidden = true;
      text.disabled = true;
      send.disabled = true;
      text.value = "";
    },

    available,
    send: sendTurn,
  };
}
