/**
 * The slides instrument, as the desk takes it: a deck of slides the persona writes one slide at a time.
 */
import { createSlides } from "./model.js";
import { tools } from "./tools.js";

/** @type {import("../contract.js").InstrumentKit} */
export default Object.freeze({
  id: "slides",
  title: "Slides",
  create: createSlides,
  tools,
  view: () => import("./view.js").then((m) => m.createView()),
});
