/**
 * The two tools and their handlers. No DOM and no SDK: a handler takes
 * the arguments and what the page knows, and returns what to draw and what to
 * send back. The page does the drawing.
 */
import { findQuote } from "./quotes.js";
import { MOODS } from "./scenarios.js";

const MAX_BEAT = 80;
const MAX_TEXT = 160;

export const SET_SCENE = Object.freeze({
  type: "function",
  name: "set_scene",
  description:
    "Update the mood meter for the character you play. Call it once when you step into the role, then after " +
    "each of the person's turns while you are in the role, even when the mood holds. When they ask how they " +
    "did, call show_debrief instead. Never mention this tool out loud.",
  parameters: {
    type: "object",
    properties: {
      mood: { type: "string", enum: [...MOODS], description: "The character's mood right now." },
      tension: {
        type: "integer",
        minimum: 0,
        maximum: 10,
        description: "How hard the character is resisting the person's ask: 0 agreed, 10 a flat refusal.",
      },
      beat: {
        type: "string",
        description: "What just changed, in 2-8 words from the character's side, e.g. 'pushes back on the budget'.",
      },
    },
    required: ["mood", "tension", "beat"],
  },
});

export const SHOW_DEBRIEF = Object.freeze({
  type: "function",
  name: "show_debrief",
  description:
    "Show the debrief card when the rehearsal ends: when the person says they are done, asks how they did, " +
    "or after about eight of their turns. Step out of the role first, and call this before you say anything " +
    "about how it went. Quotes must be the person's exact words.",
  parameters: {
    type: "object",
    properties: {
      outcome: {
        type: "string",
        enum: ["got_it", "partway", "not_yet"],
        description: "Did they get what they came for: got_it, partway, or not_yet.",
      },
      headline: { type: "string", description: "One kind, specific sentence on how it went, under 20 words." },
      went_well: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        description: "Moments that worked, each tied to their exact words.",
        items: {
          type: "object",
          properties: {
            quote: {
              type: "string",
              description: "3-15 of the person's exact words, copied character for character from their turn, numbers as written there.",
            },
            why: { type: "string", description: "Why it worked, under 15 words." },
          },
          required: ["quote", "why"],
        },
      },
      try_next: {
        type: "array",
        minItems: 1,
        maxItems: 2,
        description: "What to try next time.",
        items: {
          type: "object",
          properties: {
            quote: { type: "string", description: "Optional: their exact words this tip is about." },
            tip: { type: "string", description: "A line they could say instead, or a move to try, under 20 words." },
          },
          required: ["tip"],
        },
      },
    },
    required: ["outcome", "headline", "went_well", "try_next"],
  },
});

export const TOOLS = Object.freeze([SET_SCENE, SHOW_DEBRIEF]);

const clip = (text, max) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** A refused call: nothing drawn, and the reason goes back to her. */
const refuse = (why) => ({ draw: null, output: why, isError: true });

/**
 * set_scene: a new reading for the mood meter.
 * @returns {{draw: object|null, output: string|object, isError: boolean}}
 */
export function handleSetScene(args) {
  const mood = args?.mood;
  if (!MOODS.includes(mood)) return refuse(`mood must be one of: ${MOODS.join(", ")}`);
  const tension = Number(args?.tension);
  if (!Number.isInteger(tension) || tension < 0 || tension > 10) return refuse("tension must be an integer 0-10");
  const beat = clip(args?.beat, MAX_BEAT);
  if (beat === "") return refuse("beat is empty: say what just changed in a few words");
  return { draw: { mood, tension, beat }, output: { shown: true, mood, tension }, isError: false };
}

/**
 * show_debrief: the card, with each quote checked against the person's turns.
 *
 * @param {object} args
 * @param {string[]} turns the person's turns as heard, oldest first
 */
export function handleDebrief(args, turns) {
  const outcome = args?.outcome;
  if (!["got_it", "partway", "not_yet"].includes(outcome)) return refuse("outcome must be got_it, partway or not_yet");
  const headline = clip(args?.headline, MAX_TEXT);
  if (headline === "") return refuse("headline is empty");
  const well = Array.isArray(args?.went_well) ? args.went_well.slice(0, 3) : [];
  const next = Array.isArray(args?.try_next) ? args.try_next.slice(0, 2) : [];
  if (well.length === 0) return refuse("went_well needs at least one item with their exact words");
  if (next.length === 0) return refuse("try_next needs at least one tip");

  const check = (quote) => {
    const q = clip(quote, MAX_TEXT);
    if (q === "") return { quote: "", heard: false };
    return { quote: q, heard: findQuote(q, turns) !== null };
  };
  const wentWell = well.map((one) => ({ ...check(one?.quote), why: clip(one?.why, MAX_TEXT) }));
  const tryNext = next
    .map((one) => ({ ...check(one?.quote), tip: clip(one?.tip, MAX_TEXT) }))
    .filter((one) => one.tip !== "");
  if (tryNext.length === 0) return refuse("try_next needs at least one tip");

  const quoted = [...wentWell, ...tryNext].filter((one) => one.quote !== "");
  const heard = quoted.filter((one) => one.heard).length;
  const missed = quoted.filter((one) => !one.heard).map((one) => one.quote);
  const output = { shown: true, quotes: quoted.length, heard };
  if (missed.length > 0) {
    output.not_found = missed;
    output.note = "These quotes are not in their words as heard; the card marks them as paraphrase.";
  }
  return { draw: { outcome, headline, wentWell, tryNext, heard, quotes: quoted.length }, output, isError: false };
}
