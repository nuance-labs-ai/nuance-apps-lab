/**
 * The instruments on the canvas, in the order of their tabs.
 */
import board from "./board/index.js";
import code from "./code/index.js";
import sheet from "./sheet/index.js";
import slides from "./slides/index.js";

/** @type {readonly import("./contract.js").InstrumentKit[]} */
export const KITS = Object.freeze([sheet, slides, board, code]);
