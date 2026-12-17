/**
 * The brain this server runs on when it has no Anthropic key: a stand-in
 * that answers every request the same way, through the same events and
 * tools the model's turns use. It reads nothing and explains nothing. Its
 * map is the one in force, which is the scan's sketch until a model has
 * drawn one. For a page that shows the map its walkthrough follows that map:
 * a few stops, each on a line where one part leads to the next, so the page,
 * the persona, the hand-off and the map can be tried end to end. For a page
 * that shows the code alone it is the opening lines of a few files. Every
 * stop says that it is not the model talking.
 */
import { SCANNED } from "./map.js";
import { WALK, createTools } from "./tools.js";

export const STAND_IN_LABEL = "Demo answer";

const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("stopped"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("stopped"));
      },
      { once: true },
    );
  });

const SOURCE = /\.(m?js|ts|tsx|py|rs|go|rb|java|kt|swift|c|cpp|cs)$/;
const TESTS = /(^|\/)(test|tests)\//;
const ORDINALS = ["first", "second", "third"];
const NO_MODEL = "No model is connected, so I can't tell you what this code does.";
/** How many lines a stop on an import lights, counting the import's own. */
const HOP_LINES = 6;

/** Up to three stops, each the top of a source file. */
async function topsFrom(shelf) {
  const files = (await shelf.files()).filter((file) => SOURCE.test(file.path) && !TESTS.test(file.path));
  const stops = [];
  for (const file of files.slice(0, 3)) {
    const text = await shelf.read(file.path);
    if (!text) continue;
    const name = file.path.split("/").pop().replace(/\.[^.]+$/, "");
    stops.push({
      path: file.path,
      start: 1,
      end: Math.min(12, text.split("\n").length),
      label: `The top of ${name}`,
      say:
        `${NO_MODEL} ` +
        `What I can show is that the ${ORDINALS[stops.length]} stop lights up the opening lines of the file called ${name}, and that I'm saying this while they are lit.`,
    });
  }
  return stops;
}

/**
 * A path across the map: links that follow one another, each to a part not
 * yet met, each with the place in the code that shows it. It starts at
 * `from`, or else at a part nothing leads to.
 */
function hopsFrom(map, from, most) {
  const shown = map.links.filter((link) => link.at && !TESTS.test(link.at.path));
  const met = new Set();
  const hops = [];
  let here = from ?? (shown.find((link) => !shown.some((other) => other.to === link.from)) ?? shown[0])?.from;
  while (here !== undefined && hops.length < most) {
    met.add(here);
    const next = shown.find((link) => link.from === here && !met.has(link.to));
    if (!next) break;
    hops.push(next);
    here = next.to;
  }
  return hops;
}

/**
 * The stops of the demo: with a map, a path across it, in the code where one
 * part leads to the next; and first a stop on the map itself, when the
 * person is looking from the map's altitude.
 *
 * @param {ReturnType<import("./workspace.js").createShelf>} shelf
 * @param {import("./map.js").ProjectMap|null} map
 * @param {import("./ask.js").Showing|null} showing
 */
async function stopsFrom(shelf, map, showing) {
  if (!map) return topsFrom(shelf);
  const partOf = (id) => map.parts.find((part) => part.id === id);
  /** A part's name as it is said in the middle of a sentence. */
  const said = (id) => partOf(id).name.replace(/^(?:The|An?) /, (article) => article.toLowerCase());
  /** A sketch knows where one part imports another, and nothing of what any part is for. */
  const sketched = map.made.by === SCANNED;
  const stops = [];

  const onMap = ["map", "part", "link"].includes(showing?.kind) || (showing?.kind === "walk" && showing.altitude === "map");
  const asked = showing?.kind === "part" ? showing.id : showing?.kind === "link" ? showing.from : undefined;
  const first = partOf(asked) ? asked : undefined;
  const picked = showing?.kind === "link" ? map.links.find((link) => link.from === showing.from && link.to === showing.to && link.at) : undefined;
  const hops = picked ? [picked, ...hopsFrom(map, picked.to, 1)] : hopsFrom(map, first, onMap ? 2 : 3);
  const start = first ?? hops[0]?.from;
  if (onMap && start !== undefined) {
    stops.push({
      part: start,
      label: partOf(start).name,
      say:
        `No model is connected, so ${sketched ? "nobody has said yet what this part is for" : "I can't add to what the map says of this part"}. ` +
        `What I can show is that this stop is on the map: ${said(start)} is lit, and I'm saying this while it is.`,
    });
  }
  for (const hop of hops) {
    const text = await shelf.read(hop.at.path);
    if (!text) continue;
    stops.push({
      path: hop.at.path,
      start: hop.at.line,
      end: Math.min(hop.at.line + HOP_LINES - 1, text.split("\n").length),
      label: sketched ? `Where ${said(hop.from)} uses ${said(hop.to)}` : `${partOf(hop.from).name} ${hop.label} ${said(hop.to)}`,
      say:
        `${NO_MODEL} What I can show is ` +
        (sketched
          ? `a line where ${said(hop.from)} brings in ${said(hop.to)}, which a scan of the imports found`
          : `the line the map gives for how ${said(hop.from)} and ${said(hop.to)} connect`) +
        ", and that I'm saying this while it is lit.",
    });
  }
  return stops.length > 0 ? stops : topsFrom(shelf);
}

/**
 * @param {object} [options]
 * @param {(ms: number, signal?: AbortSignal) => Promise<void>} [options.wait] how the stand-in takes its time,
 *   so that its answer arrives the way a model's does
 */
export function createStandIn({ wait = pause } = {}) {
  /** A turn of the stand-in's, which reads and writes nothing. */
  const turn = (words) => ({ added: [], words, servedBy: "stand-in", stop: "end_turn", usage: { input: 0, output: 0, cached: 0 } });
  return {
    live: false,
    model: "stand-in",
    label: STAND_IN_LABEL,
    /**
     * @param {object} options
     * @param {import("./threads.js").Thread} options.thread
     * @param {import("./ask.js").Ask} options.ask
     * @param {(event: object) => void} options.emit
     * @param {AbortSignal} [options.signal]
     * @returns {Promise<import("./turn.js").Turn>}
     */
    async think({ thread, ask, emit, signal }) {
      for (const attachment of ask.attachments) {
        if (attachment.kind === "text") thread.shelf.add(attachment.name, attachment.text);
      }
      emit({ type: "thinking", start: true });
      for (const part of ["No model is connected, ", "so this is a fixed demo answer. ", "It shows that asking, the board and the voice all work."]) {
        emit({ type: "thinking", text: part });
        await wait(250, signal);
      }
      // The map is for a thread whose page shows it: the one in force in its project holds the demo's stops.
      const threadMaps = thread.maps;
      const standing = threadMaps ? await threadMaps.standing() : null;
      const stops = await stopsFrom(thread.shelf, standing?.map ?? null, ask.showing);
      if (stops.length === 0) return turn("No model is connected, so this is a demo, and I found no code to point at.");
      const call = `standin-${thread.turns + 1}`;
      emit({ type: "walk", op: "open", call });
      emit({ type: "walk", op: "draft", call, title: "A demo walkthrough" });
      await wait(400, signal);
      const use = createTools({ shelf: thread.shelf, board: thread.board, emit, maps: threadMaps, live: false });
      await use({ id: call, name: WALK, input: { id: "stand-in", title: "A demo walkthrough", stops } });
      return turn("No model is connected, so this is a demo. Your question got through, so here are a few stops to show how a walkthrough goes.");
    },
    /**
     * The map with no model to draw one: the map in force, which is the scan's sketch unless a model drew one
     * before, sent through the events a drawn map comes by.
     *
     * @param {object} options
     * @param {ReturnType<import("./maps.js").createMaps>} options.maps the maps of the project asked for
     * @param {(event: object) => void} options.emit
     * @param {AbortSignal} [options.signal]
     * @returns {Promise<import("./turn.js").Turn>}
     */
    async draw({ maps, emit, signal }) {
      const { map, current } = await maps.standing();
      const call = "standin-map";
      emit({ type: "map", op: "open", call });
      const names = map.parts.map((part) => part.name);
      for (const share of [1 / 3, 2 / 3, 1]) {
        emit({ type: "map", op: "draft", call, name: map.name, parts: names.slice(0, Math.ceil(names.length * share)) });
        await wait(200, signal);
      }
      emit({ type: "map", op: "done", call, map, current });
      return turn("");
    },
  };
}
