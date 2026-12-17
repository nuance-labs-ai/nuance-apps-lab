/**
 * One turn of the model: its requests streamed until it has a final message,
 * with every tool call run along the way.
 *
 * What the page is told, through `emit` (one object per event). The tools
 * (`tools.js`) add their own outcomes to these: `tool` done or failed,
 * `walk` done or failed, `board` done or failed, `map` done or failed.
 *
 * - `{type: "thinking", start: true}`, then `{type: "thinking", text}`: a
 *   summary of the model's reasoning, as it comes
 * - `{type: "note", text}`: words the model wrote before a tool call, or the
 *   page's own word that a call came written out as text and is asked for
 * - `{type: "tool", id, name, state: "start", detail}`: a look at the code or
 *   the web is starting (`detail.path` with `start` and `end`, `detail.query`,
 *   `detail.url`)
 * - `{type: "tool", id, name, state: "done"|"failed", detail}` and
 *   `{type: "sources", items: [{title, url}]}`: how a web search went
 * - `{type: "walk", op: "open", call}`, then `{type: "walk", op: "draft",
 *   call, title, labels}`: a walkthrough is on its way, with the labels of the
 *   stops written so far
 * - `{type: "map", op: "open", call}`, then `{type: "map", op: "draft", call,
 *   name, parts}`: the project's map is on its way, with the project's name
 *   and the names of the parts written so far
 * - `{type: "board", op: "open", call}`: a piece is on its way
 * - `{type: "board", op: "draft", call, id?, title?, kind?, language?, append?}`:
 *   more of it; `append` is the next part of its content
 * - `{type: "walk"|"board"|"map", op: "failed", call, why}`: drop the draft
 * - `{type: "file", op: "open", call, tool}`, then `{type: "file", op: "draft",
 *   call, path}` once its path is whole and `{type: "file", op: "draft", call,
 *   append}` as a written file's text grows: a write of a making thread is on
 *   its way (`make/writing.js` tells the page more); `{type: "file", op:
 *   "failed", call, why}` when it will not run
 * - `{type: "fallback", from, to}`: another model took the turn over
 */
import { WRITING } from "./make/tools.js";
import { partialFields, partialItems } from "./partial.js";
import { MAP, SHOW, WALK } from "./tools.js";

/** Requests in one turn that may call tools; one more may answer. */
export const STEPS_MAX = 24;
/** Times a paused turn (a long server-side tool run) is sent back to continue. */
export const RESUMES_MAX = 5;
/**
 * The API's answers to a request in fast mode that the same request at standard speed may not get: fast
 * mode's own rate limit (429) and its capacity (529), and what an account or a platform that has no fast
 * mode is told (400, 403).
 */
const NO_ROOM = new Set([400, 403, 429, 529]);
/** Times in a row a request is sent again because a tool input was not JSON. */
const GARBLED_MAX = 2;
/** Times in a turn the model is asked to make a call it wrote out as text. */
const AS_TEXT_MAX = 2;

const WRAP_UP = "That was the last step for this turn. Give your final message now.";
/** What the model is told when its last message wrote a call out as text instead of making it. */
const MAKE_THE_CALL =
  "Your last message wrote a tool call out as text instead of making it, so it did not run and nothing of it reached the board. Make the call itself now, as a tool call, and then give your final message.";
/** What the page's trace shows when that happens. */
const AS_TEXT_NOTE = "That call came written out as text, so it did not run. Asking for the call itself.";
/** The assistant's line in the history for a turn that ended after its last whole step. */
const ENDED_EARLY = "(This turn ended before I could finish. What I put on the board so far is still there.)";

/** A turn that ended without an answer, for a reason the page can show. */
export class TurnError extends Error {
  /** @param {"cut_off"|"too_many_steps"|"paused"|"as_text"} code */
  constructor(code, message) {
    super(message);
    this.name = "TurnError";
    this.code = code;
  }
}

/**
 * An assistant message's content as it goes back in the history. A message a
 * fallback model finished keeps only what the API takes back from before the
 * switch: its text, and server tool calls that have their results.
 */
export function echo(content) {
  const boundary = content.map((block) => block.type).lastIndexOf("fallback");
  if (boundary === -1) return content;
  const before = content.slice(0, boundary);
  const called = new Set(before.filter((block) => block.type === "server_tool_use").map((block) => block.id));
  const answered = new Set(before.map((block) => block.tool_use_id).filter((id) => called.has(id)));
  const kept = before.filter(
    (block) =>
      block.type === "text" ||
      block.type === "fallback" ||
      (block.type === "server_tool_use" && answered.has(block.id)) ||
      answered.has(block.tool_use_id),
  );
  return [...kept, ...content.slice(boundary)];
}

/**
 * Function-call markup, with or without a namespace prefix: an `invoke` or a `parameter` tag that names its
 * call (`<invoke name=`), a `function_calls` tag that opens on another tag or ends the text, or one that
 * closes. Case counts, and so does the shape: a generic such as `List<Parameter>`, or "an <invoke> tag" or "a
 * <function_calls> block" said in passing, is not a call.
 */
const MARKUP =
  /<(?:[A-Za-z_][\w.-]*:)?(?:(?:invoke|parameter)\s+name\s*=|function_calls\s*>\s*(?:<|$))|<\/(?:[A-Za-z_][\w.-]*:)?function_calls\s*>/;

/** A JSON key: a quoted name and a colon, after the brace or the comma before it. */
const KEY = /[{,]\s*"([^"\\\n]{1,60})"\s*:/g;

/** Every field name in a tool's input schema, those of its nested objects too. */
function fieldsOf(schema, into) {
  if (schema === null || typeof schema !== "object") return into;
  if (Array.isArray(schema)) {
    for (const one of schema) fieldsOf(one, into);
    return into;
  }
  for (const [name, inner] of Object.entries(schema.properties ?? {})) {
    into.add(name);
    fieldsOf(inner, into);
  }
  for (const key of ["items", "anyOf", "oneOf", "allOf"]) fieldsOf(schema[key], into);
  return into;
}

/** A namespace prefix of a tag, as `fn:`. */
const PREFIX = "(?:[A-Za-z_][\\w.-]*:)?";

/** Whether `text` writes a call to the tool `name` as tags: its name as a tag, and one of its `own` fields as the tag right inside. */
function tagged(text, name, own) {
  const quoted = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tags = new RegExp(`<${PREFIX}${quoted}\\s*>\\s*<${PREFIX}([A-Za-z_][\\w-]*)\\s*>`, "g");
  for (const match of text.matchAll(tags)) if (own.has(match[1])) return true;
  return false;
}

/**
 * Whether a message's text is a tool call written out instead of made: it holds function-call markup, or one
 * of `tools` written as tags (`<walkthrough><id>`), or a JSON object, alone or in an array, with a key that is
 * one of `tools`' own field names. Speech that names a brace, or says "invoke", is none of these.
 *
 * @param {string} text the message's raw text
 * @param {readonly object[]} [tools] the tools the request was sent with
 * @returns {boolean}
 */
export function writtenOut(text, tools = []) {
  if (MARKUP.test(text)) return true;
  const fields = new Set();
  for (const tool of tools) {
    const own = fieldsOf(tool?.input_schema, new Set());
    if (typeof tool?.name === "string" && own.size > 0 && tagged(text, tool.name, own)) return true;
    for (const name of own) fields.add(name);
  }
  for (const match of text.matchAll(KEY)) {
    if (!fields.has(match[1])) continue;
    // The key is inside a brace that is still open where it stands.
    let open = 0;
    for (const mark of text.slice(0, match.index + 1)) open += mark === "{" ? 1 : mark === "}" ? -1 : 0;
    if (open > 0) return true;
  }
  return false;
}

/** The words of a final message: its text after any fallback switch. */
function wordsOf(content) {
  const boundary = content.map((block) => block.type).lastIndexOf("fallback");
  return content
    .slice(boundary + 1)
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
}

/** A tool's input as the one thing worth showing: the file it read, what it searched for, the page it fetched. */
function detailOf(json) {
  let input;
  try {
    input = JSON.parse(json || "{}");
  } catch {
    // An input that is not JSON has nothing to show.
    return {};
  }
  if (input === null || typeof input !== "object") return {};
  // A pull request's number, and the side of one a code tool reads.
  const pulled = {
    ...(Number.isInteger(input.number) ? { number: input.number } : {}),
    ...(input.at === "before" || input.at === "now" ? { at: input.at } : {}),
  };
  if (typeof input.path === "string") {
    const lines = Number.isInteger(input.start) ? { start: input.start, end: Number.isInteger(input.end) ? input.end : null } : {};
    return { path: input.path.slice(0, 300), ...(typeof input.query === "string" ? { query: input.query.slice(0, 200) } : {}), ...lines, ...pulled };
  }
  if (typeof input.query === "string") return { query: input.query.slice(0, 200), ...pulled };
  if (typeof input.url === "string") return { url: input.url.slice(0, 500) };
  return pulled;
}

/** Reads one request's stream events and tells the page what they mean. */
function createReader(emit) {
  /** Open content blocks by index: `{kind: "text"|"show"|"walk"|"map"|"file"|"tool", ...}`. */
  const blocks = new Map();

  function start(index, block) {
    if (block.type === "thinking") emit({ type: "thinking", start: true });
    else if (block.type === "text") blocks.set(index, { kind: "text", text: "" });
    else if (block.type === "tool_use" && block.name === SHOW) {
      blocks.set(index, { kind: "show", call: block.id, json: "", sent: 0, said: {} });
      emit({ type: "board", op: "open", call: block.id });
    } else if (block.type === "tool_use" && block.name === WALK) {
      blocks.set(index, { kind: "walk", call: block.id, json: "", said: {} });
      emit({ type: "walk", op: "open", call: block.id });
    } else if (block.type === "tool_use" && block.name === MAP) {
      blocks.set(index, { kind: "map", call: block.id, json: "", said: {} });
      emit({ type: "map", op: "open", call: block.id });
    } else if (block.type === "tool_use" && WRITING.includes(block.name)) {
      blocks.set(index, { kind: "file", call: block.id, tool: block.name, json: "", sent: 0, said: {} });
      emit({ type: "file", op: "open", call: block.id, tool: block.name });
    } else if (block.type === "tool_use" || block.type === "server_tool_use") {
      blocks.set(index, { kind: "tool", id: block.id, name: block.name, json: "" });
    } else if (block.type === "web_search_tool_result") {
      const found = Array.isArray(block.content) ? block.content : null;
      emit({ type: "tool", id: block.tool_use_id, name: "web_search", state: found ? "done" : "failed", detail: {} });
      const items = (found ?? [])
        .filter((one) => typeof one?.url === "string")
        .map((one) => ({ title: String(one.title ?? one.url).slice(0, 160), url: one.url }));
      if (items.length > 0) emit({ type: "sources", items });
    } else if (block.type === "web_fetch_tool_result") {
      const failed = block.content?.type !== "web_fetch_result";
      emit({ type: "tool", id: block.tool_use_id, name: "web_fetch", state: failed ? "failed" : "done", detail: {} });
    } else if (block.type === "fallback") {
      emit({ type: "fallback", from: block.from?.model ?? null, to: block.to?.model ?? null });
    }
  }

  /** What is new in the input of a call that is drawn as it comes, since the page was last told. */
  function draft(block) {
    const { fields, open } = partialFields(block.json);
    if (block.kind === "walk") {
      // A walkthrough's stops are shown once checked; its title and each stop's label, as they are written.
      const labels = partialItems(block.json, "stops")
        .map((stop) => stop?.label)
        .filter((label) => typeof label === "string")
        .map((label) => label.slice(0, 80));
      const title = open !== "title" && typeof fields.title === "string" ? fields.title : block.said.title;
      if (title !== block.said.title || labels.length !== (block.said.labels ?? 0)) {
        block.said.title = title;
        block.said.labels = labels.length;
        if (title) emit({ type: "walk", op: "draft", call: block.call, title, labels });
      }
      return;
    }
    if (block.kind === "file") {
      // A write's path is told once it is whole; a whole file's text, as it grows.
      const where = block.tool === "move_file" ? "to" : "path";
      if (block.said.path === undefined && open !== where && typeof fields[where] === "string") {
        block.said.path = fields[where];
        emit({ type: "file", op: "draft", call: block.call, path: fields[where] });
      }
      const text = block.tool === "write_file" && typeof fields.text === "string" ? fields.text : "";
      if (block.said.path !== undefined && text.length > block.sent) {
        emit({ type: "file", op: "draft", call: block.call, append: text.slice(block.sent) });
        block.sent = text.length;
      }
      return;
    }
    if (block.kind === "map") {
      // A map's parts are shown once checked; the project's name and each part's name, as they are written.
      const parts = partialItems(block.json, "parts")
        .map((part) => part?.name)
        .filter((name) => typeof name === "string")
        .map((name) => name.slice(0, 80));
      const name = open !== "name" && typeof fields.name === "string" ? fields.name : block.said.name;
      if (name !== block.said.name || parts.length !== (block.said.parts ?? 0)) {
        block.said.name = name;
        block.said.parts = parts.length;
        emit({ type: "map", op: "draft", call: block.call, name: name ?? "", parts });
      }
      return;
    }
    const event = { type: "board", op: "draft", call: block.call };
    let news = false;
    // A name, a title or a kind is told once it is whole; the content, as it grows.
    for (const key of ["id", "title", "kind", "language"]) {
      if (key === open || typeof fields[key] !== "string" || fields[key] === block.said[key]) continue;
      block.said[key] = fields[key];
      event[key] = fields[key];
      news = true;
    }
    const content = fields.content ?? "";
    if (content.length > block.sent) {
      event.append = content.slice(block.sent);
      block.sent = content.length;
      news = true;
    }
    if (news) emit(event);
  }

  function delta(index, change) {
    const block = blocks.get(index);
    if (change.type === "thinking_delta") emit({ type: "thinking", text: change.thinking });
    else if (change.type === "text_delta" && block?.kind === "text") block.text += change.text;
    else if (change.type === "input_json_delta" && block) {
      block.json += change.partial_json;
      if (block.kind === "show" || block.kind === "walk" || block.kind === "map" || block.kind === "file") draft(block);
    }
  }

  function stop(index) {
    const block = blocks.get(index);
    if (block?.kind === "tool") emit({ type: "tool", id: block.id, name: block.name, state: "start", detail: detailOf(block.json) });
  }

  return {
    read(event) {
      if (event.type === "content_block_start") start(event.index, event.content_block);
      else if (event.type === "content_block_delta") delta(event.index, event.delta);
      else if (event.type === "content_block_stop") stop(event.index);
    },
    /** The request's calls will not run: its drafts are void. */
    abandon(why) {
      for (const block of blocks.values()) {
        if (block.kind === "show") emit({ type: "board", op: "failed", call: block.call, why });
        else if (block.kind === "walk") emit({ type: "walk", op: "failed", call: block.call, why });
        else if (block.kind === "map") emit({ type: "map", op: "failed", call: block.call, why });
        else if (block.kind === "file") emit({ type: "file", op: "failed", call: block.call, why });
      }
    },
  };
}

/**
 * @typedef {object} Turn
 * @property {object[]} added what follows the user message in the history
 * @property {string} words the model's final message
 * @property {string} servedBy the model that wrote the final message
 * @property {string} stop why the turn ended: the API's stop reason, or `stopped`, `error`, or a `TurnError` code
 *   when it ended early
 * @property {string|null} [refusal] a declined request's category, `null` when it gave none; absent otherwise
 * @property {unknown} [cause] what ended the turn early, for the server's log
 * @property {unknown} [slowed] the API's answer that took a turn asked for in fast mode to standard speed,
 *   for the server's log; absent from a turn that ran at the speed it asked for
 * @property {{input: number, output: number, cached: number}} usage
 */

/**
 * Run one turn.
 *
 * A turn that fails after a step finished ends early instead of throwing:
 * the steps it finished stay in the history, so the model still knows what
 * it read and what it put on the board. One that fails before that throws,
 * and leaves nothing behind.
 *
 * A message with no tool call whose text is a call written out (`writtenOut`) is not the final message: it
 * stays in the history, the model is told the call did not run and asked to make it, and the turn goes on.
 * The third such message ends the turn as one that could not finish (`as_text`), and none of its text is
 * the turn's words; so does one that comes after the last step, when a call could no longer run.
 *
 * A turn asked for in fast mode goes on at standard speed once the API turns a request of it down for lack
 * of room, or for an account that has none: that request is sent again without the speed, and so is every
 * later one of the turn, since the two speeds share no cached prefix.
 *
 * @param {object} options
 * @param {{beta: {messages: {stream: Function}}}} options.client the Anthropic client
 * @param {(error: unknown) => boolean} options.isApiError whether an error is the API's own (never retried here)
 * @param {object} options.request every request field but `messages`, fixed for the thread
 * @param {object[]} options.messages the thread's history, ending with this turn's user message
 * @param {(call: {id: string, name: string, input: unknown}, step: number, calls: object[]) => Promise<object>} options.use runs one
 *   of this server's tools and answers its `tool_result` (`tools.js`); `step` counts the turn's steps from 0, and the
 *   calls of one step run together
 * @param {(event: object) => void} options.emit
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<Turn>}
 */
export async function runTurn({ client, isApiError, request, messages, use, emit, signal }) {
  const added = [];
  const usage = { input: 0, output: 0, cached: 0 };
  let servedBy = request.model;
  let steps = 0;
  let resumes = 0;
  let garbled = 0;
  let asText = 0;
  /** How much of `added` is whole steps: a call and its result. */
  let whole = 0;
  /** The fields of every request of the turn: the thread's own, less the speed once the turn has left fast mode. */
  let fields = request;
  /** The API's answer that took the turn out of fast mode. */
  let slowed;

  /** The turn as it stands after its last whole step, or a throw when it has none. */
  const early = (stop, cause) => {
    if (whole === 0) throw cause;
    const kept = [...added.slice(0, whole), { role: "assistant", content: [{ type: "text", text: ENDED_EARLY }] }];
    return { added: kept, words: "", servedBy, stop, cause, usage, ...(slowed ? { slowed } : {}) };
  };

  for (;;) {
    const reader = createReader(emit);
    let message;
    try {
      const stream = client.beta.messages.stream({ ...fields, messages: [...messages, ...added] }, { signal });
      for await (const event of stream) reader.read(event);
      message = await stream.finalMessage();
    } catch (error) {
      if (fields.speed === "fast" && isApiError(error) && NO_ROOM.has(error.status) && !signal?.aborted) {
        const { speed, ...standard } = fields;
        fields = standard;
        slowed = error;
        reader.abandon("the request is sent again at standard speed");
        continue;
      }
      // A tool input that was not JSON rejects the stream; the request is sent again.
      if (!isApiError(error) && !signal?.aborted && garbled < GARBLED_MAX) {
        garbled += 1;
        reader.abandon("the draft came through garbled");
        continue;
      }
      reader.abandon("the turn ended early");
      return early(signal?.aborted ? "stopped" : "error", error);
    }
    garbled = 0;

    const used = message.usage ?? {};
    const cached = used.cache_read_input_tokens ?? 0;
    usage.input += (used.input_tokens ?? 0) + cached + (used.cache_creation_input_tokens ?? 0);
    usage.output += used.output_tokens ?? 0;
    usage.cached += cached;
    servedBy = message.model ?? servedBy;
    const stop = message.stop_reason;

    if (stop === "refusal") {
      reader.abandon("the request was declined");
      return { added: [], words: "", servedBy, stop, refusal: message.stop_details?.category ?? null, usage, ...(slowed ? { slowed } : {}) };
    }
    if (stop === "pause_turn") {
      if (++resumes > RESUMES_MAX) return early("paused", new TurnError("paused", "the model paused too many times"));
      added.push({ role: "assistant", content: echo(message.content) });
      continue;
    }

    const calls = message.content.filter((block) => block.type === "tool_use");
    if (calls.length === 0) {
      const words = wordsOf(message.content);
      if (writtenOut(words, fields.tools)) {
        if (asText >= AS_TEXT_MAX) return early("as_text", new TurnError("as_text", "the model kept writing its call out as text"));
        // Past the last step a call can no longer run, so there is nothing to ask for.
        if (steps >= STEPS_MAX) return early("as_text", new TurnError("as_text", "the model wrote its call out as text after its last step"));
        asText += 1;
        emit({ type: "note", text: AS_TEXT_NOTE });
        added.push({ role: "assistant", content: echo(message.content) }, { role: "user", content: [{ type: "text", text: MAKE_THE_CALL }] });
        continue;
      }
      added.push({ role: "assistant", content: echo(message.content) });
      return { added, words, servedBy, stop, usage, ...(slowed ? { slowed } : {}) };
    }
    // A call cut off at the output limit can still parse, as part of what was meant.
    if (stop === "max_tokens") {
      reader.abandon("it was cut off");
      return early("cut_off", new TurnError("cut_off", "a call was cut off before it was whole"));
    }
    if (steps >= STEPS_MAX) {
      reader.abandon("the turn ran out of steps");
      return early("too_many_steps", new TurnError("too_many_steps", "the model kept working past its last step"));
    }

    const note = wordsOf(message.content);
    if (note !== "") emit({ type: "note", text: note });
    added.push({ role: "assistant", content: echo(message.content) });
    // A step's calls run together, and all their results go back in one message, in the order of the calls. A
    // map is taken before the rest are run: a walkthrough sent beside it may stop on its parts.
    const taken = new Map(await Promise.all(calls.filter((call) => call.name === MAP).map(async (call) => [call, await use(call, steps, calls)])));
    const results = await Promise.all(calls.map((call) => taken.get(call) ?? use(call, steps, calls)));
    steps += 1;
    added.push({ role: "user", content: steps >= STEPS_MAX ? [...results, { type: "text", text: WRAP_UP }] : results });
    whole = added.length;
  }
}
