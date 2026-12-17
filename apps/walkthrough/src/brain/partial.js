/**
 * Reading a JSON object while it is still being written.
 *
 * A `show` call's input arrives as fragments of JSON text. The board draws
 * the piece as it comes, so the string fields read so far are needed long
 * before the object closes.
 */

const ESCAPES = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

/**
 * The string at `text[start]` (an opening quote), decoded as far as it goes.
 * An escape cut off at the end of the text is left out until it is whole, so
 * the value only ever grows.
 *
 * @returns {{value: string, end: number, closed: boolean}} `end` is the index after the closing quote, when closed.
 */
function readString(text, start) {
  let value = "";
  let i = start + 1;
  while (i < text.length) {
    const char = text[i];
    if (char === '"') return { value, end: i + 1, closed: true };
    if (char !== "\\") {
      value += char;
      i += 1;
      continue;
    }
    const next = text[i + 1];
    if (next === undefined) break;
    if (next === "u") {
      const hex = text.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      const code = Number.parseInt(hex, 16);
      if (Number.isNaN(code)) return { value, end: text.length, closed: false };
      value += String.fromCharCode(code);
      i += 6;
      continue;
    }
    value += ESCAPES[next] ?? next;
    i += 2;
  }
  return { value, end: text.length, closed: false };
}

/** The index after the value at `text[start]` when it is not a string, or -1 if it has not ended yet. */
function skipValue(text, start) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      const read = readString(text, i);
      if (!read.closed) return -1;
      i = read.end;
      continue;
    }
    if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") {
      if (depth === 0) return i;
      depth -= 1;
    } else if (char === "," && depth === 0) return i;
    i += 1;
  }
  return -1;
}

const skipSpace = (text, i) => {
  while (i < text.length && /\s/.test(text[i])) i += 1;
  return i;
};

/**
 * Each top-level key of the object in `text`, with where its value starts,
 * for as far as the text goes: it stops at the first value that is not whole.
 */
function* entries(text) {
  let i = skipSpace(text, 0);
  if (text[i] !== "{") return;
  i += 1;
  while (i < text.length) {
    i = skipSpace(text, i);
    if (text[i] === ",") {
      i += 1;
      continue;
    }
    if (text[i] !== '"') return;
    const key = readString(text, i);
    if (!key.closed) return;
    i = skipSpace(text, key.end);
    if (text[i] !== ":") return;
    i = skipSpace(text, i + 1);
    if (i >= text.length) return;
    yield { key: key.value, at: i };
    if (text[i] === '"') {
      const value = readString(text, i);
      if (!value.closed) return;
      i = value.end;
    } else {
      const end = skipValue(text, i);
      if (end === -1) return;
      i = end;
    }
  }
}

/**
 * The top-level string fields of a JSON object that may be unfinished.
 *
 * @param {string} text the object's JSON so far
 * @returns {{fields: Record<string, string>, open: string|null}} each string
 *   field read so far, and the name of the one still being written, if any
 */
export function partialFields(text) {
  const fields = {};
  let open = null;
  for (const { key, at } of entries(text)) {
    if (text[at] !== '"') continue;
    const value = readString(text, at);
    fields[key] = value.value;
    if (!value.closed) open = key;
  }
  return { fields, open };
}

/** The index after the object that opens at `text[start]`, or -1 if it has not closed yet. */
function closeOf(text, start) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      const read = readString(text, i);
      if (!read.closed) return -1;
      i = read.end;
      continue;
    }
    if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return -1;
}

/**
 * The whole objects written so far in the array at top-level field `name`
 * of a JSON object that may be unfinished.
 *
 * @param {string} text the object's JSON so far
 * @param {string} name the field that holds the array
 * @returns {object[]}
 */
export function partialItems(text, name) {
  for (const { key, at } of entries(text)) {
    if (key !== name) continue;
    const items = [];
    if (text[at] !== "[") return items;
    let i = at + 1;
    for (;;) {
      i = skipSpace(text, i);
      if (text[i] === ",") {
        i += 1;
        continue;
      }
      if (text[i] !== "{") break;
      const end = closeOf(text, i);
      if (end === -1) break;
      try {
        items.push(JSON.parse(text.slice(i, end)));
      } catch {
        break;
      }
      i = end;
    }
    return items;
  }
  return [];
}
