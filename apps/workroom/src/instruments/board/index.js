/**
 * The board: sticky notes, shapes and arrows the persona arranges and the
 * person can move by hand.
 */
import { createBoard } from "./model.js";
import { tools } from "./tools.js";

/** @type {import("../contract.js").InstrumentKit} */
export default Object.freeze({
  id: "board",
  title: "Board",
  create: createBoard,
  tools,
  view: () => import("./view.js").then((m) => m.createView()),
});
