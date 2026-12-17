/**
 * What the model may call: the code (list, search, read), the project's map,
 * the board (a walkthrough of the code, or a piece of its own), and the web.
 *
 * A thread's list is the one for what its page can show (`toolsFor`). Each
 * list is frozen and always sent whole and in this order. A thinking block
 * is only valid against the tools that preceded it, so a thread whose tools
 * changed could not send its history back.
 */

import { AFTER_MAX, WHEN_MAX, afterFrom, flowOf } from "./flow.js";
import { LINKS_MAX, PARTS_MAX, PARTS_MIN, PART_KINDS, briefing, partOf } from "./map.js";
import { fenced, theirsOf } from "./pr/brief.js";
import { rowAt, untestedOf } from "./pr/change.js";
import { NONE_OPEN, rowOf, runPr } from "./pr/tools.js";
import { FENCE, count } from "./pr/words.js";
import { SPOKEN_MAX, remedy, spokenLine } from "./spoken.js";
import { SEARCH_MAX } from "./workspace.js";

/** The tools this server runs itself. */
export const LIST = "list_files";
export const SEARCH = "search_code";
export const READ = "read_file";
export const MAP = "map";
export const WALK = "walkthrough";
export const GO = "go_to_stop";
export const SHOW = "show";
/** The tools of a thread of pull requests, beside those. */
export const OPEN = "open_pull_request";
export const CHANGE = "read_change";

/** What a piece on the board can be. */
export const KINDS = Object.freeze(["html", "svg", "markdown", "code"]);

/** The longest piece the board takes, in characters. */
export const CONTENT_MAX = 400_000;
/** The most lines one read returns, and the most a stop lights up. */
export const READ_LINES_MAX = 600;
export const STOP_LINES_MAX = 60;
export const STOPS_MAX = 8;
const LISTED_MAX = 400;

const CODE_TOOLS = [
  {
    name: LIST,
    description:
      "List the files of the code being explained, with their sizes. With no path it lists everything, or, for a large project, " +
      "each folder with how many files it holds. Call it with a folder's path to see inside that folder.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string", description: "A folder, like 'src/brain'. Leave out for the top." } },
    },
  },
  {
    name: SEARCH,
    description:
      "Find lines of the code that contain some text, whatever its case. Returns each match as path:line: text. " +
      "Use it to find where a name is defined or used before reading the file around it.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The text to find, like 'handOff(' or 'session-ended'." },
        path: { type: "string", description: "Only search under this folder or file." },
      },
      required: ["query"],
    },
  },
  {
    name: READ,
    description:
      `Read a file of the code, with its line numbers. Returns at most ${READ_LINES_MAX} lines a call; pass start and end for a part of a ` +
      "long file. The line numbers it shows are the ones a walkthrough's stops use.",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "The file, as list_files names it." },
        start: { type: "integer", description: "The first line to read. Leave out for the top." },
        end: { type: "integer", description: "The last line to read." },
      },
      required: ["path"],
    },
  },
];

const MAP_TOOL = {
  name: MAP,
  description:
    "Draw the project's map: the few parts that matter and how they connect. The board shows it when the person zooms out, every " +
    "stop of a walkthrough is placed on it, and a stop may name one of its parts. " +
    `A good map has ${PARTS_MIN} to ${PARTS_MAX} parts: the ones a person needs in their head to follow this code, named the way the people who ` +
    "work on it would say them aloud ('the desk', not a file's or a folder's name), each with what it is for and the files that make it. " +
    "Besides code that does something (kind part), a part can be something the code passes around or keeps (kind thing: a request, a stop), " +
    "only when the code hands it from part to part and the person needs the word, or someone or something outside the code that it deals with " +
    "(kind outside: the person, a service it calls). " +
    "Where the parts fall into a few larger areas a person would draw a box around ('The page', 'The server', 'Outside'), say which area " +
    "each part belongs to with `group`: the map draws the parts of one area together. Use few areas, and give none to a part that stands alone. " +
    "A link says who hands what to whom, as a verb phrase read from one part to the other, with the one place in the code that shows it " +
    "when there is one. The imports the scan found are where to start reading, not the result: name what the code does, not how its folders lie. " +
    "Put every file that holds code that matters in one part: a stop in a file that no part holds is on no part of the map. " +
    "The map is kept for this version of the code and shown to everyone who opens the page. To change it, call this again with the complete map. " +
    "Write the fields in the order listed.",
  // Stream the parts as they are written, so the page can name them as they come.
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      name: { type: "string", description: "The project's name, as a person says it." },
      summary: { type: "string", description: "What the project is, in a sentence or two of plain spoken English." },
      parts: {
        type: "array",
        description: `The parts, ${PARTS_MIN} to ${PARTS_MAX} of them, in the order a person would best meet them.`,
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "A short stable name, lowercase words joined by dashes, like 'the-desk'. Links and stops name the part by it." },
            name: { type: "string", description: "The part as a person says it: 'The desk'. A few words, said aloud by the persona." },
            kind: {
              type: "string",
              enum: [...PART_KINDS],
              description: "part: code that does something. thing: something the code passes around or keeps. outside: an actor or a service outside the code.",
            },
            group: {
              type: "string",
              description:
                "The larger area this part belongs to, in a few words: 'The page', 'The server', 'Outside'. The parts that share a group are drawn " +
                "together, inside one box, so give every part of an area the same words, and name the area for what its parts share, not after " +
                "one of them. Use few areas, the ones a person would draw a box around, and leave this out for a part that stands alone.",
            },
            summary: { type: "string", description: "One or two plain spoken sentences on what it is for. The persona may say them." },
            files: {
              type: "array",
              description: "The files that make it, each as list_files names it. Leave empty for what is outside the code and for most things.",
              items: {
                type: "object",
                properties: {
                  path: { type: "string", description: "The file, as list_files names it." },
                  role: { type: "string", description: "The file's job in this part, in a few words." },
                },
                required: ["path", "role"],
              },
            },
          },
          required: ["id", "name", "kind", "summary", "files"],
        },
      },
      links: {
        type: "array",
        description: `How the parts connect, at most ${LINKS_MAX} links, and one at most from any part to any other.`,
        items: {
          type: "object",
          properties: {
            from: { type: "string", description: "The id of the part that acts." },
            to: { type: "string", description: "The id of the part it acts on." },
            label: { type: "string", description: "A verb phrase read from the first part to the second, like 'hands the question to'." },
            at: {
              type: "object",
              description: "Where in the code this happens, when one place shows it: a line you have read. Leave out when no one place does.",
              properties: {
                path: { type: "string", description: "The file, as read_file names it." },
                line: { type: "integer", description: "The line, as read_file numbers it." },
              },
              required: ["path", "line"],
            },
          },
          required: ["from", "to", "label"],
        },
      },
    },
    required: ["name", "summary", "parts", "links"],
  },
};

const WALK_TOOL = {
  name: WALK,
  description:
    "Take the person through the code on the board, one stop at a time. A stop is on the map or in the code. A stop in the code names a file " +
    "and lines: the board shows the file with those lines lit up. A stop on the map names a part: the board shows the project's map with " +
    "that part lit up. Either way the persona explains the stop aloud from what you write in `say`. The person can look at the whole " +
    "walkthrough from three altitudes: on the map it is a path across the parts, as a flow it is a chart of its stops and what leads to " +
    "each, and in the code it is the stop's lit lines. Call this whenever the person asks how something works, where something happens, how " +
    "the parts fit or what a file does. Read the lines first: every stop in the code must name real lines you have read, and every stop on " +
    "the map a part of the map. To change a walkthrough, call it again with the same id.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "A short stable name, lowercase with dashes, like 'how-a-request-runs'." },
      title: { type: "string", description: "A few words the person reads on the walkthrough's tab." },
      stops: {
        type: "array",
        description:
          `The stops, in the order the persona tells them: the order that makes the explanation easiest to follow, which is often the order the code runs in. Usually three to five; never more than ${STOPS_MAX}. ` +
          "Each stop has either path, start and end (a stop in the code) or part (a stop on the map), never both.",
        items: {
          type: "object",
          properties: {
            path: { type: "string", description: "For a stop in the code: the file, as read_file names it." },
            start: { type: "integer", description: "For a stop in the code: the first line to light up." },
            end: {
              type: "integer",
              description: `For a stop in the code: the last line to light up. At most ${STOP_LINES_MAX} lines a stop: light up what matters, not the whole function.`,
            },
            part: { type: "string", description: "For a stop on the map: the id of the part to light up. Needs a drawn map." },
            label: { type: "string", description: "A few words for the stop in the list beside the board, like 'The request is queued'." },
            say: {
              type: "string",
              description:
                "What the persona tells the person at this stop: two or three plain spoken sentences, about forty words, on what these lines do, or what " +
                "this part is for, and why it matters. Name things as a person would say them aloud ('the hand off function', not symbols or paths).",
            },
            after: {
              type: "array",
              description:
                "Leave this out for a stop that follows the one before it, as nearly every stop does. Use it only where the code really branches " +
                `or comes back together and the person needs to see that to follow the answer: the earlier stops that lead to this one, at most ${AFTER_MAX}. ` +
                "Two stops that come after the same stop, each with a `when`, make that stop a decision in the flow; a stop that comes after two " +
                "stops is where two branches meet again. Never use it to decorate a straight run.",
              items: {
                type: "object",
                properties: {
                  stop: { type: "integer", description: "The number of an earlier stop, counting from 1." },
                  when: {
                    type: "string",
                    description:
                      `The condition under which that stop leads to this one, in a few plain words the person reads in the flow, at most ${WHEN_MAX} characters: ` +
                      "'if the question is running', 'if it is still waiting'. Leave out when it always leads here.",
                  },
                },
                required: ["stop"],
              },
            },
          },
          required: ["label", "say"],
        },
      },
    },
    required: ["id", "title", "stops"],
  },
};

/** The walkthrough of a thread whose page shows the code alone: every stop is on lines, and follows the one before it. */
const LINES_WALK_TOOL = {
  name: WALK,
  description:
    "Take the person through the code on the board, one stop at a time. At each stop the board shows the file with the stop's lines " +
    "lit up, and the persona explains those lines aloud from what you write in `say`. Call this whenever the person asks how " +
    "something works, where something happens, or what a file does. Read the lines first: every stop must name real lines you have read. " +
    "To change a walkthrough, call it again with the same id.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "A short stable name, lowercase with dashes, like 'how-a-request-runs'." },
      title: { type: "string", description: "A few words the person reads on the walkthrough's tab." },
      stops: {
        type: "array",
        description: `The stops, in the order that makes the explanation easiest to follow, which is often the order the code runs in. Usually three to five; never more than ${STOPS_MAX}.`,
        items: {
          type: "object",
          properties: {
            path: { type: "string", description: "The file, as read_file names it." },
            start: { type: "integer", description: "The first line to light up." },
            end: { type: "integer", description: `The last line to light up. At most ${STOP_LINES_MAX} lines a stop: light up what matters, not the whole function.` },
            label: { type: "string", description: "A few words for the stop in the list beside the code, like 'The request is queued'." },
            say: {
              type: "string",
              description:
                "What the persona tells the person at this stop: two or three plain spoken sentences, about forty words, on what these lines do and why it matters. " +
                "Name things as a person would say them aloud ('the hand off function', not symbols or paths).",
            },
          },
          required: ["path", "start", "end", "label", "say"],
        },
      },
    },
    required: ["id", "title", "stops"],
  },
};

const GO_TOOL = {
  name: GO,
  description:
    "Move a walkthrough that is already on the board to one of its stops; the persona explains from that stop on. " +
    "Call this when the person asks to go back, skip ahead or hear a stop again.",
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "The walkthrough's id." },
      stop: { type: "integer", description: "The stop to go to, counting from 1." },
    },
    required: ["id", "stop"],
  },
};

/**
 * A piece of the model's own, for a thread whose page shows the map. How the parts fit is on that board
 * already, as the map and as stops on its parts, so a piece is for what none of its altitudes can be.
 */
const SHOW_TOOL = {
  name: SHOW,
  description:
    "Put a piece of your own on the board, in a tab of its own, for what the board cannot be from any of its three altitudes: " +
    "a sequence of messages over time, a table of cases, notes, a rewrite of some code. " +
    "How the parts fit is never a piece: that is the project's map, and a walkthrough with stops on its parts. " +
    "Call this when a picture or a page explains more than the map, a walkthrough's flow or lit-up lines can. " +
    "To revise a piece, call it again with the same id and the complete new content. " +
    "Write the fields in the order listed, content last.",
  // Stream the content as it is written, so the board fills in live.
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      id: { type: "string", description: "A short stable name for this piece, lowercase with dashes, like 'data-flow'. Reuse it to replace the piece." },
      title: { type: "string", description: "A few words the person reads on the piece's tab." },
      kind: {
        type: "string",
        enum: [...KINDS],
        description:
          "html: a complete self-contained page (inline CSS and JavaScript) for anything visual or interactive. " +
          "svg: one <svg> element, for a diagram. " +
          "markdown: prose, notes and tables. " +
          "code: source the person will copy.",
      },
      language: { type: "string", description: "For kind code only: the language, like 'python'." },
      content: { type: "string", description: "The piece itself, complete." },
    },
    required: ["id", "title", "kind", "content"],
  },
};

/** The piece of a thread whose page shows the code alone: with no map on its board, a drawing is how the parts are shown to fit. */
const LINES_SHOW_TOOL = {
  ...SHOW_TOOL,
  description:
    "Put a piece of your own on the board: a diagram of how the parts fit, a table, notes, a rewrite of some code. " +
    "Call this when a picture or a page explains more than lit-up lines can. " +
    "To revise a piece, call it again with the same id and the complete new content. " +
    "Write the fields in the order listed, content last.",
};

/** `value`, frozen all the way down. */
function frozen(value) {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

const WEB_TOOLS = [
  { type: "web_search_20260209", name: "web_search", max_uses: 4 },
  { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4 },
];

/** The tools that read the code: list, search, read. A making thread reads its started project with them. */
export const READING_TOOLS = CODE_TOOLS;

/** Every tool: for a thread whose page shows the map and a walkthrough's flow as well as the code. */
export const TOOLS = frozen([...CODE_TOOLS, MAP_TOOL, WALK_TOOL, GO_TOOL, SHOW_TOOL, ...WEB_TOOLS]);

/**
 * The tools of a thread whose page shows the code alone: no map to draw, a walkthrough of stops on lines, and a
 * piece that may be a drawing of how the parts fit.
 */
const LINE_TOOLS = frozen([...CODE_TOOLS, LINES_WALK_TOOL, GO_TOOL, LINES_SHOW_TOOL, ...WEB_TOOLS]);

/** One of the code tools, for a thread of pull requests: the same, with `at` last, which reads a side of the open one. */
const withAt = (tool, description) => ({
  ...tool,
  input_schema: { ...tool.input_schema, properties: { ...tool.input_schema.properties, at: { type: "string", enum: ["before", "now"], description } } },
});

const SIDES_ARE =
  'Leave out to WHAT this computer\'s checkout. "before": the pull request\'s code where its branch started; "now": its latest commit as fetched. ';
const PR_LIST = withAt(
  CODE_TOOLS[0],
  SIDES_ARE.replace("WHAT", "list") +
    "With at, it lists this project's folder at that commit, and then the files of the change outside the folder, whose paths begin with ../. Needs an open pull request.",
);
const PR_SEARCH = withAt(
  CODE_TOOLS[1],
  SIDES_ARE.replace("WHAT", "search") +
    "With at, it searches this project's folder only, never the files of the change outside it: read those with read_file. Needs an open pull request.",
);
const PR_READ = withAt(
  CODE_TOOLS[2],
  SIDES_ARE.replace("WHAT", "read") +
    "With at, it reads a file of this project's folder, or a file of the change outside it by its path beginning with ../. Needs an open pull request.",
);

/** A stop's side, a walk's `covers` and its last stop, for the walkthroughs of a thread of pull requests. */
const SIDE = {
  type: "string",
  enum: ["before", "now"],
  description:
    'For a stop on the open pull request: "before" lights lines as they were, "now" as they are in it, with the line numbers read_change or read_file at that side showed. ' +
    "Its path is the one read_change gives, a file outside this project's folder included; a file the change does not touch has no side. Leave out for this computer's checkout.",
};
const COVERS = {
  type: "string",
  description:
    "For a large pull request walked a part at a time: the part, the top folder, or the files outside this project's folder, that this walk covers, " +
    "by the group's id as the first page of read_change's index lists it.",
};
const CLOSE = {
  type: "object",
  description: "The last stop of every walk of the change: what it says and what it does. The server adds what was not tested and every file not walked.",
  properties: {
    label: { type: "string" },
    say: { type: "string", description: "What the persona says at this stop: two or three spoken sentences." },
    claims: {
      type: "array",
      description: "The description's claims, at most six, each found or not found in the change as you read it.",
      items: { type: "object", properties: { text: { type: "string" }, found: { type: "boolean" } }, required: ["text", "found"] },
    },
  },
  required: ["say", "claims"],
};

/** A walkthrough tool, for a thread of pull requests: its stops may have a side, and the walk a `covers` and a `close`. */
function withSides(tool) {
  const { id, title, stops, ...rest } = tool.input_schema.properties;
  const { path, start, end, ...more } = stops.items.properties;
  return {
    ...tool,
    input_schema: {
      ...tool.input_schema,
      properties: {
        id,
        title,
        covers: COVERS,
        stops: { ...stops, items: { ...stops.items, properties: { path, start, end, side: SIDE, ...more } } },
        ...rest,
        close: CLOSE,
      },
    },
  };
}
const PR_WALK_TOOL = withSides(WALK_TOOL);
const PR_LINES_WALK_TOOL = withSides(LINES_WALK_TOOL);

const OPEN_TOOL = {
  name: OPEN,
  description:
    "Open a pull request of this project's GitHub repository by its number: the server fetches its change and gives you its brief, the server's facts " +
    "and then the author's own words. Call it when the person names one, and when the request says one is open on the board. One is open at a time; " +
    "opening another replaces it.",
  input_schema: { type: "object", properties: { number: { type: "integer", description: "The pull request's number, like 645." } }, required: ["number"] },
};

const CHANGE_TOOL = {
  name: CHANGE,
  description:
    "Read the open pull request's change. With no path: a page of its index, 200 files a page, each with its kind, its lines in and out, its part of " +
    "the map, and why it can't be read when it can't; the first page lists every group of the change by its id, the id a walk's covers names. Paths " +
    "are written from this project's folder; a file of the change outside the folder has a path beginning with ../ and no part. With a path: that " +
    "file's hunks, each with its old and new line numbers and the lines of both sides, 400 lines a call; page asks for the next. Read a hunk here " +
    "before a stop of a walkthrough lights any of its lines.",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "A file of the change, as the index names it. Leave out for the index." },
      page: { type: "integer", description: "The page to read, counting from 1. Leave out for the first." },
    },
  },
};

/** The tools of a thread of pull requests whose page shows the map: no web tool, since every word of the change is someone's. */
const PR_TOOLS = frozen([PR_LIST, PR_SEARCH, PR_READ, MAP_TOOL, PR_WALK_TOOL, GO_TOOL, SHOW_TOOL, OPEN_TOOL, CHANGE_TOOL]);
/** And whose page shows the code alone. */
const PR_LINE_TOOLS = frozen([PR_LIST, PR_SEARCH, PR_READ, PR_LINES_WALK_TOOL, GO_TOOL, LINES_SHOW_TOOL, OPEN_TOOL, CHANGE_TOOL]);

/**
 * The tools of a thread, which are for what its page can show and never change while it lasts.
 *
 * @param {import("./threads.js").Shows} shows
 * @param {boolean} [pulls] the thread is one of pull requests
 */
export const toolsFor = (shows, pulls = false) => (pulls ? (shows.map ? PR_TOOLS : PR_LINE_TOOLS) : shows.map ? TOOLS : LINE_TOOLS);

/** The tools of a turn that only draws the map: there is no board to put anything on, and nobody to explain to. */
export const DRAWING_TOOLS = frozen([...CODE_TOOLS, MAP_TOOL]);

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * A `show` call's input as a piece, or why it is not one. The input streamed
 * without the API checking it, so everything is checked here before the
 * board takes it.
 *
 * @returns {{ok: true, piece: {id: string, title: string, kind: string, language: string, content: string}} | {ok: false, why: string}}
 */
export function pieceFrom(input) {
  if (!isObject(input)) return { ok: false, why: "the input is not an object" };
  const { id, title, kind, language, content } = input;
  if (typeof id !== "string" || !ID.test(id)) return { ok: false, why: "id must be lowercase letters, digits and dashes" };
  if (typeof title !== "string" || title.trim() === "") return { ok: false, why: "title is missing" };
  if (!KINDS.includes(kind)) return { ok: false, why: `kind must be one of ${KINDS.join(", ")}` };
  if (typeof content !== "string" || content.trim() === "") return { ok: false, why: "content is missing" };
  if (content.length > CONTENT_MAX) return { ok: false, why: `content is over ${CONTENT_MAX} characters` };
  if (language !== undefined && typeof language !== "string") return { ok: false, why: "language must be a string" };
  return {
    ok: true,
    piece: { id, title: title.trim().slice(0, 120), kind, language: (language ?? "").trim().slice(0, 40), content },
  };
}

/**
 * @typedef {import("./flow.js").Lead} Lead
 * @typedef {{path: string, start: number, end: number, label: string, say: string, part?: string|null, after?: Lead[]}} LineStop
 *   a stop in the code. `part` is there when the project has a map: the id of the part that holds the file,
 *   `null` for a file in none
 * @typedef {{part: string, label: string, say: string, after?: Lead[]}} PartStop a stop on the map: a part, and
 *   no lines
 * @typedef {LineStop|PartStop} Stop a stop follows the one before it, unless `after` names the earlier stops
 *   that lead to it
 * @typedef {{id: string, title: string, stops: Stop[]}} Walk
 */

/** The most claims a walk's last stop weighs, and the longest each is. */
const CLAIMS_MAX = 6;
const CLAIM_MAX = 200;
/** A side as a stop's refusal says it. */
const SIDE_WORD = Object.freeze({ before: "Before", now: "Now" });

/** Whether a stop's lines meet a hunk's on its side; a side the hunk has no lines on meets nothing. */
const meets = (start, end, { start: from, count }) => count > 0 && start <= from + count - 1 && end >= from;

/**
 * Why a label may not stand on a pull request, or `null`: the board shows it and her note quotes it, so it is held to
 * what she may say, whole.
 */
function labelBar(label, theirs) {
  const { line, dropped } = spokenLine(label, { pulls: true, theirs });
  return dropped.length === 0 && line === label.trim().replace(/\s+/g, " ") ? null : remedy(dropped);
}

/** Reasons that refuse a stop's words whole: the author's text, which a sentence left out would leave told in part. */
const THEIRS_TOLD = ["names a file", "repeats their words"];

/** The remedy for words that tell the author's text, or `null`. */
function toldBar(dropped) {
  const told = dropped.find((reason) => THEIRS_TOLD.includes(reason));
  return told ? remedy([told]) : null;
}

/**
 * A walk's last stop on the open pull request, as the model wrote it, or why it is not one.
 *
 * @returns {{ok: true, close: {label: string, say: string, claims: {text: string, found: boolean}[]}} | {ok: false, why: string}}
 */
function closeFrom(close, theirs) {
  if (!isObject(close)) return { ok: false, why: "close is not an object" };
  const { label, say, claims } = close;
  if (typeof say !== "string" || say.trim() === "") return { ok: false, why: "close has nothing to say" };
  if (say.length > SPOKEN_MAX) return { ok: false, why: `close says too much to say aloud; keep it under ${SPOKEN_MAX} characters` };
  const { line, dropped } = spokenLine(say, { pulls: true, theirs });
  const told = toldBar(dropped);
  if (told) return { ok: false, why: `close's say can't be said: ${told}` };
  if (line === "") return { ok: false, why: `close: nothing in say can be said aloud; ${remedy(dropped, "write plain spoken sentences")}` };
  const whole = Array.isArray(claims) && claims.length <= CLAIMS_MAX && claims.every((claim) => isObject(claim) && typeof claim.text === "string" && claim.text.trim() !== "" && typeof claim.found === "boolean");
  if (!whole) return { ok: false, why: `close's claims must be a list of at most ${CLAIMS_MAX}, each with its text and whether it was found` };
  const barred = typeof label === "string" && label.trim() !== "" ? labelBar(label, theirs) : null;
  if (barred) return { ok: false, why: `close's label can't be said: ${barred}` };
  return {
    ok: true,
    close: {
      label: typeof label === "string" && label.trim() !== "" ? label.trim().slice(0, 80) : "What it says and what it does",
      say: line,
      claims: claims.map((claim) => ({ text: claim.text.trim().slice(0, CLAIM_MAX), found: claim.found })),
    },
  };
}

/**
 * A `walkthrough` call's input as a walkthrough whose every stop names real
 * lines or a part of the map, or why it is not one, in words the model can
 * act on.
 *
 * On a thread of pull requests a stop may have a side: lines of the open one's change at Before or Now, read from
 * its pinned commits, found by their row of the index and lit only inside hunks the model was given. A walk with
 * such stops ends on its `close`, and may say which group of the change it `covers`. There, a refusal names no path:
 * a path may be the author's.
 *
 * @param {unknown} input
 * @param {(path: string, side?: "before"|"now") => Promise<string|null>} read a file's text: of the checkout, or
 *   with a side, of the open pull request at that side
 * @param {object} [on] what the walkthrough's page shows of it above its lines
 * @param {import("./map.js").ProjectMap|null} [on.map] the map in force: each stop in the code is placed on it.
 *   With none, every stop is lines
 * @param {boolean} [on.parts] whether a stop may name one of its parts: the map is one somebody drew
 * @param {boolean} [on.branches] whether a stop may say which stops lead to it. Without it every stop follows
 *   the one before, and an `after` is left out
 * @param {boolean} [on.pulls] the thread is one of pull requests: a stop may have a side, and no refusal names a path
 * @param {import("./pr/pulls.js").Opened|null} [on.sides] the open pull request, whose change a side stop is on
 * @param {Set<string>} [on.told] the hunks the model was given, as `<row path>#<n>`
 * @param {import("./spoken.js").Theirs|null} [on.theirs] what of the open pull request is its author's text, which no
 *   label or words may tell
 * @returns {Promise<{ok: true, walk: Walk, lit: string[]} | {ok: false, why: string}>} `lit`: the rows a side stop
 *   lights, by their path
 */
export async function walkFrom(input, read, { map = null, parts = false, branches = false, pulls = false, sides = null, told = new Set(), theirs = null } = {}) {
  if (!isObject(input)) return { ok: false, why: "the input is not an object" };
  const { id, title, stops } = input;
  if (typeof id !== "string" || !ID.test(id)) return { ok: false, why: "id must be lowercase letters, digits and dashes" };
  if (typeof title !== "string" || title.trim() === "") return { ok: false, why: "title is missing" };
  if (!Array.isArray(stops) || stops.length === 0) return { ok: false, why: "stops must be a list with at least one stop" };
  if (stops.length > STOPS_MAX) return { ok: false, why: `at most ${STOPS_MAX} stops; merge or drop some` };
  const closing = pulls && input.close !== undefined;
  if (closing && !sides) return { ok: false, why: "close is for a walk of the open pull request" };
  if (closing && stops.length > STOPS_MAX - 1) return { ok: false, why: `at most ${STOPS_MAX - 1} stops before the close, which is the last; merge or drop some` };
  if (pulls && input.covers !== undefined && !sides?.change.groups.some((group) => group.id === input.covers)) {
    return { ok: false, why: "covers must be a group's id, as the first page of read_change lists them" };
  }
  const checked = [];
  const lit = [];
  for (const [at, stop] of stops.entries()) {
    const where = `stop ${at + 1}`;
    if (!isObject(stop)) return { ok: false, why: `${where} is not an object` };
    const { path, start, end, part, label, say } = stop;
    if (pulls && stop.side !== undefined && stop.side !== "before" && stop.side !== "now") return { ok: false, why: `${where}: side must be before or now` };
    const side = pulls && (stop.side === "before" || stop.side === "now") ? stop.side : null;
    let place;
    // Where there is no map at all, there are no parts to name: a stop is lines.
    if (map && typeof path !== "string" && typeof part === "string" && !side) {
      if (!parts) {
        return { ok: false, why: `${where} names a part, and the project has no map yet: draw the map first with the map tool, then send the walkthrough again` };
      }
      if (!map.parts.some((one) => one.id === part)) {
        return { ok: false, why: `${where}: the map has no part "${part}"; its parts are ${map.parts.map((one) => one.id).join(", ")}` };
      }
      place = { part };
    } else {
      if (typeof path !== "string") return { ok: false, why: map ? `${where} has no path, and no part` : `${where} has no path` };
      if (side && !sides) return { ok: false, why: `${where} is on the pull request, and none is open: open it with open_pull_request first` };
      // On a thread of pull requests the path may be the author's: a refusal says where, never what.
      const there = side ? ` at ${SIDE_WORD[side]}` : " in this computer's checkout";
      const hit = side ? rowOf(sides, path, side) : null;
      const found = hit?.row ?? null;
      if (side && !found) {
        const other = rowAt(sides.change, path, side === "now" ? "before" : "now");
        return { ok: false, why: other ? `${where}: there is no file at that path${there}; use a path read_change gives` : `${where}: that file is not in the change; a stop with a side is on a file read_change lists` };
      }
      const row = hit?.number ?? 0;
      // A row that can't be read here has no hunks to have read: nothing of it can be told.
      if (found?.note) return { ok: false, why: `${where}: row ${row} of the change can't be read here` };
      if (found && ((side === "before" && found.kind === "new") || (side === "now" && found.kind === "gone"))) {
        return { ok: false, why: `${where}: row ${row} of the change has no ${SIDE_WORD[side]} side` };
      }
      const text = await read(path, side ?? undefined);
      if (text === null) {
        return { ok: false, why: pulls ? `${where}: there is no file at that path${there}; use a path list_files shows` : `${where}: there is no file "${path}"; use a path list_files shows` };
      }
      const lines = text.split("\n").length;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
        return { ok: false, why: `${where}: start and end must be line numbers, start first` };
      }
      if (end > lines) return { ok: false, why: pulls ? `${where}: that file has ${lines} lines${there}, and the stop ends at ${end}` : `${where}: "${path}" has ${lines} lines, and the stop ends at ${end}` };
      if (end - start + 1 > STOP_LINES_MAX) {
        return { ok: false, why: `${where} lights up ${end - start + 1} lines; at most ${STOP_LINES_MAX}, so narrow it or split it` };
      }
      // Read before tell: a stop inside a hunk of the change lights only lines the model was given.
      if (found) {
        const unread = (sides.change.hunks(found.path) ?? []).find((hunk) => meets(start, end, side === "before" ? hunk.old : hunk.now) && !told.has(`${found.path}#${hunk.n}`));
        if (unread) {
          return { ok: false, why: `${where} lights lines of hunk ${unread.n} of row ${row} of the change at ${SIDE_WORD[side]}, which you have not read: read that file with read_change first` };
        }
        lit.push(found.path);
      }
      place = { path, start, end, ...(side ? { side } : {}) };
      // A file outside the project's folder has no place on the map: the board titles it by its path from the top.
      if (found && path.startsWith("../")) place = { ...place, part: null, shown: side === "before" && found.from === path ? found.fromShown : found.shown };
    }
    if (typeof label !== "string" || label.trim() === "") return { ok: false, why: `${where} has no label` };
    const barred = pulls ? labelBar(label, theirs) : null;
    if (barred) return { ok: false, why: `${where}'s label can't be said: ${barred}` };
    if (typeof say !== "string" || say.trim() === "") return { ok: false, why: `${where} has nothing to say` };
    if (say.length > SPOKEN_MAX) return { ok: false, why: `${where} says too much to say aloud; keep it under ${SPOKEN_MAX} characters` };
    // What the persona is given is what may be said: markup and a line naming the page's model are left out.
    const { line, dropped } = spokenLine(say, { pulls, theirs });
    const toldOf = toldBar(dropped);
    if (toldOf) return { ok: false, why: `${where}'s say can't be said: ${toldOf}` };
    if (line === "") return { ok: false, why: `${where}: nothing in say can be said aloud; ${remedy(dropped, "write plain spoken sentences")}` };
    // A stop in the code is on the map too, in the part that holds its file.
    const held = place.path !== undefined && map && place.part === undefined ? { part: partOf(map, place.path) } : {};
    const led = branches ? afterFrom(stop.after, at + 1) : { ok: true, after: [] };
    if (!led.ok) return led;
    checked.push({ ...place, label: label.trim().slice(0, 80), say: line, ...held, ...(led.after.length > 0 ? { after: led.after } : {}) });
  }
  if (lit.length > 0 && !closing) return { ok: false, why: "a walk of the pull request ends on its close" };
  if (pulls && input.covers !== undefined && !closing) return { ok: false, why: "covers is for a walk of the pull request, which ends on its close" };
  const walk = { id, title: title.trim().slice(0, 120), stops: checked };
  if (!closing) return { ok: true, walk, ...(pulls ? { lit } : {}) };
  const last = closeFrom(input.close, theirs);
  if (!last.ok) return last;
  return {
    ok: true,
    walk: { ...walk, ...(typeof input.covers === "string" ? { covers: input.covers } : {}), stops: [...checked, { kind: "close", ...last.close }] },
    lit,
  };
}

/** `text` from line `start` to line `end`, at most `most` lines, each with its number. */
export function numbered(text, start = 1, end = Infinity, most = READ_LINES_MAX) {
  const lines = text.split("\n");
  const from = Math.max(1, start);
  const to = Math.min(lines.length, end, from + most - 1);
  const width = String(to).length;
  const body = lines.slice(from - 1, to).map((line, at) => `${String(from + at).padStart(width)}| ${line}`);
  return { body: body.join("\n"), from, to, of: lines.length };
}

/**
 * A search's matches as the model reads them: the first `max`, a line that was cut ending with " …", and, when
 * there were more than `max` (the search is asked for one more than it shows), a line of its own that says so,
 * since the files after them were not searched.
 *
 * @param {import("./workspace.js").Match[]} matches
 * @param {number} max the most matches shown
 */
export function found(matches, max) {
  const lines = matches.slice(0, max).map((match) => `${match.path}:${match.line}: ${match.text}${match.cut ? " …" : ""}`);
  if (matches.length > max) {
    lines.push(`Only the first ${max} matches are shown, in the order the files are listed; later files were not searched. Search under a folder or a file for the rest.`);
  }
  return lines.join("\n");
}

/** The listing for `under`: the files, or, when there are too many, the folders with their counts. */
export function listing(files, under = "") {
  const prefix = under ? `${under.replace(/\/+$/, "")}/` : "";
  const inside = files.filter((file) => file.path.startsWith(prefix));
  if (inside.length === 0) return under ? `Nothing is under "${under}".` : "There are no files.";
  if (inside.length <= LISTED_MAX) return inside.map((file) => `${file.path} (${file.bytes} bytes)`).join("\n");
  const folders = new Map();
  const loose = [];
  for (const file of inside) {
    const rest = file.path.slice(prefix.length);
    const cut = rest.indexOf("/");
    if (cut === -1) loose.push(`${file.path} (${file.bytes} bytes)`);
    else folders.set(prefix + rest.slice(0, cut), (folders.get(prefix + rest.slice(0, cut)) ?? 0) + 1);
  }
  const lines = [...folders].map(([folder, count]) => `${folder}/ (${count} files)`);
  return `${inside.length} files, too many to list at once. Folders:\n${[...lines, ...loose].join("\n")}\n\nCall list_files with a folder's path to see inside it.`;
}

/** The most of the change's files outside the project's folder one `list_files` with `at` names. */
const OUTSIDE_LISTED_MAX = 200;

/** What a call that reads the pull request is told while an open of its own step is under way. */
const OPENING = "The pull request is still being opened: read it in your next step, once its brief is back.";

/** What a second `open_pull_request` of one step is told: the opens would race, and the last to finish would stay. */
const ONE_OPEN = "One pull request is opened at a time, and this step already opens one. Ask the person before opening another.";

const failed = (call, content) => ({ type: "tool_result", tool_use_id: call.id, is_error: true, content });
const answered = (call, content) => ({ type: "tool_result", tool_use_id: call.id, content });

/** A list as it is said: "a", "a and b", "a, b and c". */
const listed = (items) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * The map in force, when it is one somebody drew and the model has not been told of: drawn outside its
 * conversation, or drawn again since. The board notes that the model now is told, so it is told once.
 *
 * @param {ReturnType<import("./maps.js").createMaps>} maps
 * @param {{map: object|null}} board holds the drawn map the model was last told of
 * @returns {Promise<import("./map.js").Standing|null>} the map to tell the model of, or `null` when it knows it
 */
export async function untold(maps, board) {
  const standing = await maps.standing();
  if (!standing.drawn || board.map === standing.map) return null;
  board.map = standing.map;
  return standing;
}

/**
 * Runs the tools this server owns.
 *
 * @param {object} options
 * @param {ReturnType<import("./workspace.js").createShelf>} options.shelf the code
 * @param {{put: (name: string) => number, walks: Map<string, number>, map?: object|null}} options.board counts
 *   the versions of a piece or a walkthrough, keeps how many stops each walkthrough has, and holds the drawn
 *   map the model was last told of
 * @param {(event: object) => void} options.emit
 * @param {ReturnType<import("./maps.js").createMaps>|null} [options.maps] the project's maps, for a thread whose
 *   page shows the map. Without them none can be drawn, and a walkthrough is stops on lines, each following the
 *   one before it
 * @param {string} [options.by] the label of the model that calls, for the maps it draws
 * @param {boolean} [options.live] whether a model calls. With none, the scan's sketch is all the map there
 *   will be, so a stop may name one of its parts
 * @param {AbortSignal} [options.signal] stops the turn, and with it a `map` call that waits for another drawing
 * @param {import("./threads.js").Pulls|null} [options.pull] the thread's pull requests, on a thread of them: its tools
 *   open and read one, and read its code at a side (`at`). Without it, the code tools read only the checkout
 * @param {object|null} [options.pulls] the server's pull requests (`pr/pulls.js`), which open and read one
 * @param {{id: string, name: string, path: string}|null} [options.project] the thread's project, whose pull requests
 *   these are
 * @returns {(call: {id: string, name: string, input: unknown}, step?: number, calls?: object[]) => Promise<object>} runs
 *   one call of the model's `step`, whose calls are `calls`, and answers its `tool_result`; a call that cannot run is
 *   answered with an error, never thrown
 */
export function createTools({ shelf, board, emit, maps = null, by = "", live = true, signal, pull = null, pulls = null, project = null }) {
  const done = (call, ok) => emit({ type: "tool", id: call.id, name: call.name, state: ok ? "done" : "failed", detail: {} });
  // A step's calls run together, so a walk is checked against the hunks read before its step began, and nothing reads
  // the pull request while an open of the same step is under way.
  let stepOn;
  let readBefore = new Set();
  let opening = 0;

  /** A map drawn outside this conversation while a turn runs, or drawn again, reaches the model with the next result it is given. */
  async function news() {
    const standing = maps && live ? await untold(maps, board) : null;
    return standing ? `\n\nSince you were last told of the map, it has been drawn. ${briefing(standing)}` : "";
  }

  async function draw(call) {
    if (!maps) {
      // The call was told to the page as it was written: its draft is void.
      const why = "This server keeps no map.";
      emit({ type: "map", op: "failed", call: call.id, why });
      return failed(call, why);
    }
    // One map is drawn at a time: a call that comes while another drawing is under way waits for that one.
    let turn;
    try {
      turn = await maps.enter(call.id, signal);
    } catch {
      emit({ type: "map", op: "failed", call: call.id, why: "the turn ended early" });
      return failed(call, "The turn was stopped while this map waited for another that was being drawn.");
    }
    if (turn.won) {
      // The other drawing gave a map, and it is the one kept: the board shows it, and the model works from it.
      board.map = turn.won;
      emit({ type: "map", op: "done", call: call.id, map: turn.won, current: true });
      return answered(
        call,
        "The map was drawn while you wrote yours, so yours was not kept. One map is drawn at a time, and the board shows the one that was. " +
          "Work from it: a stop of a walkthrough names its parts by the ids below, not by yours. Call map again only if it does not fit the code you read.\n\n" +
          briefing({ map: turn.won, current: true, drawn: true }),
      );
    }
    let taken;
    try {
      taken = await maps.take(call.input, by);
    } finally {
      turn.end();
    }
    if (!taken.ok) {
      emit({ type: "map", op: "failed", call: call.id, why: taken.why });
      return failed(call, taken.why);
    }
    board.map = taken.map;
    emit({ type: "map", op: "done", call: call.id, map: taken.map, current: true });
    const { parts, links } = taken.map;
    const loose =
      taken.loose.length === 0
        ? ""
        : ` ${taken.loose.length} ${taken.loose.length === 1 ? "file of code is" : "files of code are"} in no part, so a stop there is on no part of the map: ` +
          `${taken.loose.slice(0, 12).join(", ")}${taken.loose.length > 12 ? " and more" : ""}. Call map again with them placed only if a walkthrough is likely to stop there.`;
    return answered(
      call,
      `The map is kept, with ${parts.length} parts and ${links.length} links, and the board can show it. ` +
        `A stop of a walkthrough may now name a part by its id: ${listed(parts.map((part) => part.id))}.${loose}`,
    );
  }

  /**
   * A code tool with `at`, on a thread of pull requests: the open one's code at that side, from the store. All of it is
   * the author's text, so the whole answer stands inside one fence, and a refusal names no path.
   */
  async function codeAt(call, input) {
    const open = pull.open;
    if (!open) return failed(call, NONE_OPEN);
    const side = input.at;
    const at = pulls.at(open, side);
    const first = open.author.first;
    const fence = side === "now" ? FENCE.now(first) : FENCE.before();
    const path = typeof input.path === "string" ? input.path.trim() : "";
    const climbs = path.startsWith("..");
    if (call.name === LIST) {
      const outside = await at.outside();
      // The change's files outside the folder are listed up to a bound; the index has every one.
      const lines = (files) => {
        const shown = files.slice(0, OUTSIDE_LISTED_MAX).map((file) => `${file.path} (${file.bytes} bytes)`);
        const more = files.length - shown.length;
        return [...shown, ...(more > 0 ? [`And ${count(more, "more file")} of the change outside this project's folder: read_change's index lists them all.`] : [])].join("\n");
      };
      let text;
      if (climbs) {
        const under = `${path.replace(/\/+$/, "")}/`;
        const inside = outside.filter((file) => file.path.startsWith(under));
        text = inside.length > 0 ? lines(inside) : "Nothing is under that folder.";
      } else {
        text = listing(await at.files(), path);
        if (path === "" && outside.length > 0) text += `\n\nOutside this project's folder, the files of the change:\n${lines(outside)}`;
      }
      return answered(call, fenced(text, FENCE.names(first)));
    }
    if (call.name === SEARCH) {
      if (typeof input.query !== "string" || input.query.trim() === "") return failed(call, "query is missing");
      if (climbs) return failed(call, "search_code with at searches this project's folder only. Read a file of the change outside it with read_file and at.");
      const matches = await at.search(input.query, { under: path, max: SEARCH_MAX + 1 });
      return answered(call, fenced(matches.length === 0 ? `Nothing in the code contains "${input.query}".` : found(matches, SEARCH_MAX), fence));
    }
    if (typeof input.path !== "string") return failed(call, "path is missing");
    const text = await at.read(input.path);
    if (text === null) return failed(call, `There is no file at that path at ${side === "now" ? "Now" : "Before"}. Use a path list_files with at shows.`);
    const ranged = Number.isInteger(input.start) || Number.isInteger(input.end);
    const read = numbered(text, Number.isInteger(input.start) ? input.start : 1, Number.isInteger(input.end) ? input.end : Infinity);
    const more = read.to < read.of && !Number.isInteger(input.end) ? ` More follows: read again from line ${read.to + 1}.` : "";
    // A file of the change read whole at a side counts as read, though it is not walked.
    const row = !ranged && read.from === 1 && read.to === read.of ? rowAt(open.change, input.path, side) : null;
    if (row) pull.wholeRead(row.path);
    return answered(call, fenced(`${input.path}, lines ${read.from} to ${read.to} of ${read.of}.${more}\n${read.body}`, fence));
  }

  async function code(call) {
    const input = isObject(call.input) ? call.input : {};
    if (pull && (input.at === "before" || input.at === "now")) return codeAt(call, input);
    if (call.name === LIST) {
      const listed = listing(await shelf.files(), typeof input.path === "string" ? input.path.trim() : "");
      // On a thread of pull requests a path may be the author's, and is never said back outside a fence.
      return answered(call, pull && listed.startsWith("Nothing is under ") ? "Nothing is under that folder." : listed);
    }
    if (call.name === SEARCH) {
      if (typeof input.query !== "string" || input.query.trim() === "") return failed(call, "query is missing");
      const matches = await shelf.search(input.query, { under: typeof input.path === "string" ? input.path : "", max: SEARCH_MAX + 1 });
      if (matches.length === 0) return answered(call, `Nothing in the code contains "${input.query}".`);
      return answered(call, found(matches, SEARCH_MAX));
    }
    if (typeof input.path !== "string") return failed(call, "path is missing");
    const text = await shelf.read(input.path);
    if (text === null && pull) return failed(call, "There is no file at that path in this computer's checkout. Use a path list_files shows.");
    if (text === null) return failed(call, `There is no file "${input.path}". Use a path list_files shows.`);
    const read = numbered(text, Number.isInteger(input.start) ? input.start : 1, Number.isInteger(input.end) ? input.end : Infinity);
    const more = read.to < read.of && !Number.isInteger(input.end) ? ` More follows: read again from line ${read.to + 1}.` : "";
    return answered(call, `${input.path}, lines ${read.from} to ${read.to} of ${read.of}.${more}\n${read.body}`);
  }

  /**
   * A walk of a thread of pull requests, once accepted: its side stops' rows are lit, its last stop is given what
   * nothing tested and every file no walk of this pin lit, and it carries the pin its stops were made on.
   */
  function onPin({ walk, lit }) {
    const open = pull.open;
    pull.lights(lit);
    const closed = walk.stops.map((stop) =>
      stop.kind === "close" ? { ...stop, untested: untestedOf(open.change), notWalked: pull.notWalked(pulls) } : stop,
    );
    const pinned = lit.length > 0 || closed.some((stop) => stop.kind === "close");
    return { ...walk, stops: closed, ...(pinned ? { pr: { number: open.number, base: open.pin.base, head: open.pin.head } } : {}) };
  }

  async function run(call) {
    if (call.name === LIST || call.name === SEARCH || call.name === READ) {
      const result = await code(call);
      done(call, !result.is_error);
      return result;
    }
    if ((call.name === OPEN || call.name === CHANGE) && pull) {
      if (call.name === OPEN) opening += 1;
      let ran;
      try {
        ran = await runPr(call, { pulls, project, pull, emit });
      } finally {
        if (call.name === OPEN) opening -= 1;
      }
      done(call, !ran.error);
      return ran.error ? failed(call, ran.content) : answered(call, ran.content);
    }
    if (call.name === MAP) return draw(call);
    if (call.name === WALK) {
      const standing = maps ? await maps.standing() : null;
      const open = pull?.open ?? null;
      const read = (path, side) => (side && open ? pulls.at(open, side).read(path) : shelf.read(path));
      const checked = await walkFrom(call.input, read, {
        map: standing?.map ?? null,
        parts: Boolean(standing) && (standing.drawn || !live),
        branches: Boolean(standing),
        ...(pull ? { pulls: true, sides: open, told: readBefore, theirs: open ? theirsOf(open) : null } : {}),
      });
      if (!checked.ok) {
        emit({ type: "walk", op: "failed", call: call.id, why: checked.why });
        return failed(call, checked.why);
      }
      const walk = pull ? onPin(checked) : checked.walk;
      const version = board.put(`walk:${walk.id}`);
      board.walks.set(walk.id, walk.stops.length);
      emit({ type: "walk", op: "done", call: call.id, ...walk, version });
      // The model is told how its `after`s were read: which stops the flow shows as decisions.
      const { decisions } = flowOf(checked.walk.stops);
      const branching = decisions.length === 0 ? "" : `, and its flow branches at stop${decisions.length === 1 ? "" : "s"} ${listed(decisions)}`;
      const close = walk.stops.find((stop) => stop.kind === "close");
      const counted = close ? ` Its last stop says what wasn't tested, and counts the ${close.notWalked.left} ${close.notWalked.left === 1 ? "file" : "files"} not walked.` : "";
      return answered(
        call,
        `The walkthrough "${walk.title}" is on the board with ${walk.stops.length} stops${branching}. ` +
          `After your final message, the persona takes the person through it stop by stop.${counted}`,
      );
    }
    if (call.name === GO) {
      const input = isObject(call.input) ? call.input : {};
      const stops = board.walks.get(input.id);
      if (stops === undefined) return failed(call, `There is no walkthrough with id "${input.id}" on the board.`);
      if (!Number.isInteger(input.stop) || input.stop < 1 || input.stop > stops) return failed(call, `That walkthrough has stops 1 to ${stops}.`);
      emit({ type: "walk", op: "go", call: call.id, id: input.id, stop: input.stop });
      return answered(call, `The board is at stop ${input.stop}. After your final message, the persona explains from there.`);
    }
    if (call.name === SHOW) {
      const checked = pieceFrom(call.input);
      if (!checked.ok) {
        emit({ type: "board", op: "failed", call: call.id, why: checked.why });
        return failed(call, JSON.stringify({ error: checked.why, INVALID_JSON: JSON.stringify(call.input ?? null).slice(0, 2_000) }));
      }
      const version = board.put(`piece:${checked.piece.id}`);
      emit({ type: "board", op: "done", call: call.id, ...checked.piece, version });
      return answered(call, `On the board as "${checked.piece.title}", version ${version}.`);
    }
    return failed(call, `There is no tool named ${call.name}.`);
  }

  /**
   * Runs one call of `step`: calls given the same step are one step of the model's, run together. Without a step,
   * the call is a step of its own. With the step's calls, an open among them is known before any of them runs, so
   * every other pull-request call of the step is answered the same, listed before the open or after it.
   */
  return async function use(call, step, calls = [call]) {
    if (pull && (step === undefined || step !== stepOn)) {
      stepOn = step;
      readBefore = new Set(pull.read);
    }
    const reads = call.name === CHANGE || call.name === WALK || ((call.name === LIST || call.name === SEARCH || call.name === READ) && isObject(call.input) && (call.input.at === "before" || call.input.at === "now"));
    const opener = calls.find((one) => one.name === OPEN);
    const opens = pull !== null && (opening > 0 || (opener !== undefined && opener !== call));
    if (opens && (reads || call.name === OPEN)) {
      done(call, false);
      return failed(call, call.name === OPEN ? ONE_OPEN : OPENING);
    }
    try {
      const result = await run(call);
      return result.is_error ? result : { ...result, content: result.content + (await news()) };
    } catch (error) {
      done(call, false);
      return failed(call, `The tool failed: ${error instanceof Error ? error.message : "unknown error"}.`);
    }
  };
}
