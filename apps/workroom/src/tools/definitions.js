/**
 * Every tool the session is minted with: the canvas's own four, then each
 * instrument's. The server mints with this list and the desk answers to it,
 * so the two cannot disagree. No DOM: the server imports this file.
 *
 * A description is read in two places. All of it is read in a task, where
 * the calls are made. While she talks, the persona is told what her tools can
 * do from its first sentence, and with it any later
 * sentence that reads as saying when to use the tool. So a first sentence
 * says what the tool does in about 90 characters, and what follows is worded
 * for a task alone ("For when the user ..."): it does not tell its
 * reader to use or call the tool, and does not open with a word that says
 * when. That keeps what she is told short beside her prompt.
 */
import { canvas } from "../desk/tools.js";
import { tools as board } from "../instruments/board/tools.js";
import { tools as code } from "../instruments/code/tools.js";
import { tools as sheet } from "../instruments/sheet/tools.js";
import { tools as slides } from "../instruments/slides/tools.js";

/** The most tools a session runs: the service drops the rest with only a warning at mint. */
export const MAX_TOOLS = 16;

export const TOOLS = Object.freeze([
  ...canvas.definitions,
  ...sheet.definitions,
  ...slides.definitions,
  ...board.definitions,
  ...code.definitions,
]);
