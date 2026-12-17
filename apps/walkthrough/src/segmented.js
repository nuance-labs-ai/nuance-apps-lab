/**
 * A choice of one among a few, drawn as a segmented control: a radiogroup
 * whose parts are buttons with `role="radio"`. One part is checked; it alone
 * is a Tab stop, and the arrow keys move the choice from the part the
 * keyboard is on, wrapping at the ends.
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.group the radiogroup: its radios are its `[role="radio"]` descendants, and the
 *   one that starts checked is marked `aria-checked="true"` in the markup
 * @param {(radio: HTMLElement) => void} [options.onPick] the person chose `radio`, by a press or by a key
 * @returns {{picked: () => HTMLElement, check: (radio: HTMLElement) => void}} `picked` is the radio that is
 *   checked; `check` chooses `radio` from outside, without a press: the mark and the Tab stop go to it, the
 *   keyboard's focus stays where it is, and `onPick` is not told. A node that is not one of the group's radios
 *   changes nothing
 */
export function createSegmented({ group, onPick = () => {} }) {
  const radios = [...group.querySelectorAll('[role="radio"]')];
  const picked = () => radios.find((radio) => radio.getAttribute("aria-checked") === "true") ?? radios[0];

  function check(radio) {
    for (const other of radios) {
      other.setAttribute("aria-checked", String(other === radio));
      other.tabIndex = other === radio ? 0 : -1;
    }
  }
  check(picked());

  for (const radio of radios) {
    radio.addEventListener("click", () => {
      check(radio);
      onPick(radio);
    });
  }
  group.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    // The keys step from the part the keyboard is on: a choice made from outside leaves the focus on a part
    // that is no longer the checked one.
    const from = radios.includes(event.target) ? event.target : picked();
    const next = radios[(radios.indexOf(from) + step + radios.length) % radios.length];
    check(next);
    next.focus();
    onPick(next);
  });

  return {
    picked,
    check(radio) {
      if (radios.includes(radio)) check(radio);
    },
  };
}
