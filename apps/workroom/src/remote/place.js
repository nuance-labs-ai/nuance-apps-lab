/**
 * The person's own place on a copy of the canvas: the sheet, the slide or the file they brought in front
 * themselves, kept in front of them while the big screen's work goes on arriving.
 *
 * What the big screen sends says which of them is in front there. A model that read it as it is would turn
 * to her sheet, slide or file, and its view would lose the person's place on the way. So the text is read
 * first by a second model of the instrument, one that is never drawn. That model is asked, in the
 * instrument's own vocabulary, to put the person's place in front, and what it then serializes is what the
 * drawn model reads, once.
 */

/** @typedef {import("../instruments/contract.js").Instrument} Instrument */
/** @typedef {import("../instruments/contract.js").InstrumentKit} InstrumentKit */
/** @typedef {import("../instruments/contract.js").Op} Op */

/**
 * The change that brings in front, on what the big screen sent (`hers`), what is in front on the device
 * (`mine`): null where it is no longer there to bring. An instrument that is not named has no front of its own.
 * @type {Record<string, (mine: any, hers: any) => Op | null>}
 */
const FRONT = {
  sheet: (mine) => ({ op: "front", sheet: mine.front }),
  // A slide is known by its id: its number changes as slides come and go before it.
  slides: (mine, hers) => {
    const slide = mine.slides[mine.front - 1];
    const at = slide ? hers.slides.findIndex((each) => each.id === slide.id) : -1;
    return at < 0 ? null : { op: "show", slide: at + 1 };
  },
  code: (mine) => (mine.front ? { op: "show", path: mine.front } : null),
};

/**
 * @param {InstrumentKit} kit
 * @returns {(drawn: Instrument, text: string) => string} what the big screen sent, with the sheet, slide or
 *   file that is in front on the drawn model in front; as it was sent where theirs is gone, or where the
 *   text cannot be read
 */
export function createPlace(kit) {
  const front = FRONT[kit.id];
  /** @type {Instrument | null} */
  let copy = null;
  return (drawn, text) => {
    if (!front) return text;
    copy ??= kit.create();
    if (!copy.restore(text).ok) return text;
    const op = front(drawn.state(), copy.state());
    return op && copy.apply(op, { by: "user" }).ok ? copy.serialize() : text;
  };
}
