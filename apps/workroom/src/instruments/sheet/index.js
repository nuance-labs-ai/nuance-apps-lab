/** The sheet, as the desk puts it on the canvas. */

import { createSheet } from "./model.js";
import { tools } from "./tools.js";

/** @type {import("../contract.js").InstrumentKit} */
export default {
  id: "sheet",
  title: "Sheet",
  create: createSheet,
  tools,
  view: () => import("./view.js").then((m) => m.createView()),
};
