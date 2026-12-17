/**
 * The code instrument: a small project of plain HTML, CSS and JavaScript, an
 * editor for it and a preview that runs it.
 */

import { createCode } from "./model.js";
import { tools } from "./tools.js";

/** @type {import("../contract.js").InstrumentKit} */
export default {
  id: "code",
  title: "Code",
  create: createCode,
  tools,
  view: () => import("./view.js").then((m) => m.createView()),
};
