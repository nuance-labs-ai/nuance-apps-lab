/**
 * Putting words on the clipboard.
 *
 * A browser gives a page its own way to the clipboard only where the page
 * was loaded securely. The board alone, on a phone or a tablet, is loaded
 * over plain http from an address on the network, and has none. There the
 * words are copied through a selection, made for a moment in a field that
 * nobody sees.
 */

/**
 * @param {string} text
 * @param {HTMLElement} [host] where the field that holds the selection stands for that moment
 * @returns {Promise<boolean>} whether the words were copied. What held the keyboard's focus has it again
 */
export async function copyText(text, host = document.body) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const held = document.activeElement;
    const box = document.createElement("textarea");
    box.className = "visually-hidden";
    box.value = text;
    box.readOnly = true;
    host.append(box);
    box.select();
    let done = false;
    try {
      done = document.execCommand("copy");
    } catch {
      done = false;
    }
    box.remove();
    held?.focus?.({ preventScroll: true });
    return done;
  }
}
