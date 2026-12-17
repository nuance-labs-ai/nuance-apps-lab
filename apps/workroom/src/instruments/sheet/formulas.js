/**
 * The sheet's formulas: a tokenizer, a recursive-descent parser and an
 * evaluator over plain cell maps. No DOM, no eval. An error is a value
 * (`{error: "#DIV/0!"}`), never a throw.
 */

/** The furthest a reference can reach. */
export const GRID = Object.freeze({ columns: 26, rows: 200 });

/** @typedef {{error: string}} Fault */
/** @typedef {number | string | boolean | null | Fault} Value */

const fault = (code) => Object.freeze({ error: code });
export const DIV0 = fault("#DIV/0!");
export const REF = fault("#REF!");
export const NAME = fault("#NAME?");
export const VALUE = fault("#VALUE!");
export const CYCLE = fault("#CYCLE!");
export const NA = fault("#N/A");
const FAULTS = { "#DIV/0!": DIV0, "#REF!": REF, "#NAME?": NAME, "#VALUE!": VALUE, "#CYCLE!": CYCLE, "#N/A": NA };

/** @param {unknown} v @returns {v is Fault} */
export const isError = (v) => v !== null && typeof v === "object" && typeof (/** @type {Fault} */ (v).error) === "string";

/** @param {number} index from 0 @returns {string} "A" … "Z", "AA" … */
export function colName(index) {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** @param {string} letters @returns {number} the column's index from 0 */
export function colIndex(letters) {
  let n = 0;
  const text = letters.toUpperCase();
  for (let i = 0; i < text.length; i += 1) n = n * 26 + (text.charCodeAt(i) - 64);
  return n - 1;
}

/**
 * A number written as people write them: 1,200 · $1,200.50 · 45% · -3.
 * @param {string} text
 * @returns {number | null} null when the text is not a number
 */
export function numeric(text) {
  const m = /^(-)?\s*[$€£]?\s*(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*(%)?$/.exec(String(text).trim());
  if (!m || (m[2] === undefined && m[3] === undefined)) return null;
  const n = Number((m[2] || "0").replace(/,/g, "") + (m[3] || ""));
  if (!Number.isFinite(n)) return null;
  return (m[1] ? -n : n) / (m[4] ? 100 : 1);
}

/** A value as plain text, with no grouping: what `&` joins and what a reader of the sheet is given. */
export function plain(v) {
  if (v === null || v === undefined) return "";
  if (isError(v)) return v.error;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(Number(v.toPrecision(12)));
  return String(v);
}

// ---- tokens ------------------------------------------------------------------

const RE = {
  space: /\s+/y,
  string: /"((?:[^"]|"")*)"/y,
  error: /#(?:DIV\/0!|REF!|NAME\?|VALUE!|CYCLE!|N\/A)/y,
  sheet: /(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!/y,
  rows: /(\$?)(\d{1,4}):(\$?)(\d{1,4})(?![\d.])/y,
  number: /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y,
  cells: /(\$?)([A-Za-z]{1,3})(\$?)(\d{1,4})(?::(\$?)([A-Za-z]{1,3})(\$?)(\d{1,4}))?(?![A-Za-z0-9_(])/y,
  cols: /(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(])/y,
  name: /[A-Za-z_][A-Za-z0-9_.]*/y,
  op: /<>|<=|>=|[-+*/^&=<>%(),;]/y,
};

class Bad extends Error {}

const at = (re, src, i) => {
  re.lastIndex = i;
  return re.exec(src);
};

/**
 * A reference as written. Indexes count from 0; `abs` says which parts carry a `$`.
 * @typedef {object} RefToken
 * @property {"ref"} t
 * @property {string | null} sheet
 * @property {"cells" | "cols" | "rows"} kind
 * @property {boolean} single one cell, not a range
 * @property {number} c1 @property {number} r1 @property {number} c2 @property {number} r2
 * @property {{c1: boolean, r1: boolean, c2: boolean, r2: boolean}} abs
 * @property {number} from @property {number} to where it sits in the formula's text
 */

/** A reference at `i`, with or without a sheet's name before it. */
function refAt(src, i, sheet, from) {
  let m = at(RE.rows, src, i);
  if (m) {
    return {
      t: "ref", sheet, kind: "rows", single: false, from, to: i + m[0].length,
      c1: 0, c2: GRID.columns - 1, r1: Number(m[2]) - 1, r2: Number(m[4]) - 1,
      abs: { c1: false, c2: false, r1: m[1] === "$", r2: m[3] === "$" },
    };
  }
  m = at(RE.cells, src, i);
  if (m) {
    const single = m[6] === undefined;
    return {
      t: "ref", sheet, kind: "cells", single, from, to: i + m[0].length,
      c1: colIndex(m[2]), r1: Number(m[4]) - 1,
      c2: single ? colIndex(m[2]) : colIndex(m[6]), r2: single ? Number(m[4]) - 1 : Number(m[8]) - 1,
      abs: { c1: m[1] === "$", r1: m[3] === "$", c2: (single ? m[1] : m[5]) === "$", r2: (single ? m[3] : m[7]) === "$" },
    };
  }
  m = at(RE.cols, src, i);
  if (m) {
    return {
      t: "ref", sheet, kind: "cols", single: false, from, to: i + m[0].length,
      c1: colIndex(m[2]), c2: colIndex(m[4]), r1: 0, r2: GRID.rows - 1,
      abs: { c1: m[1] === "$", c2: m[3] === "$", r1: false, r2: false },
    };
  }
  return null;
}

/** @param {string} src a formula without its leading equals sign */
function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    let m = at(RE.space, src, i);
    if (m) {
      i += m[0].length;
      continue;
    }
    if ((m = at(RE.string, src, i))) {
      tokens.push({ t: "str", v: m[1].replace(/""/g, '"') });
    } else if ((m = at(RE.error, src, i))) {
      tokens.push({ t: "err", v: FAULTS[m[0]] });
    } else if ((m = at(RE.sheet, src, i))) {
      const sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
      const ref = refAt(src, i + m[0].length, sheet, i);
      if (!ref) throw new Bad("a sheet's name with no cells after it");
      tokens.push(ref);
      i = ref.to;
      continue;
    } else {
      const ref = refAt(src, i, null, i);
      if (ref) {
        tokens.push(ref);
        i = ref.to;
        continue;
      }
      if ((m = at(RE.number, src, i))) tokens.push({ t: "num", v: Number(m[0]) });
      else if ((m = at(RE.name, src, i))) tokens.push({ t: "name", v: m[0].toUpperCase() });
      else if ((m = at(RE.op, src, i))) tokens.push({ t: "op", v: m[0] });
      else throw new Bad(`unexpected ${src[i]}`);
    }
    i += m[0].length;
  }
  return tokens;
}

// ---- the parser ----------------------------------------------------------------

/** @param {string} src a formula without its leading equals sign @returns {object} a tree; a formula that cannot be read is a #VALUE! leaf */
function parse(src) {
  let tokens;
  try {
    tokens = tokenize(src);
  } catch {
    return { k: "err", v: VALUE };
  }
  let i = 0;
  const peek = () => tokens[i];
  const isOp = (v) => i < tokens.length && tokens[i].t === "op" && tokens[i].v === v;
  const take = (v) => {
    if (!isOp(v)) return false;
    i += 1;
    return true;
  };

  const binary = (next, ops) => () => {
    let left = next();
    for (;;) {
      const tok = peek();
      if (!tok || tok.t !== "op" || ops.indexOf(tok.v) < 0) return left;
      i += 1;
      left = { k: "bin", op: tok.v, a: left, b: next() };
    }
  };

  function primary() {
    const tok = peek();
    if (!tok) throw new Bad("the formula ends early");
    i += 1;
    if (tok.t === "num") return { k: "val", v: tok.v };
    if (tok.t === "str") return { k: "val", v: tok.v };
    if (tok.t === "err") return { k: "err", v: tok.v };
    if (tok.t === "ref") return { k: "ref", ref: tok };
    if (tok.t === "name") {
      if (take("(")) {
        const args = [];
        if (!take(")")) {
          do args.push(compare());
          while (take(",") || take(";"));
          if (!take(")")) throw new Bad("a bracket is not closed");
        }
        return { k: "call", name: tok.v, args };
      }
      if (tok.v === "TRUE") return { k: "val", v: true };
      if (tok.v === "FALSE") return { k: "val", v: false };
      return { k: "err", v: NAME };
    }
    if (tok.t === "op" && tok.v === "(") {
      const inner = compare();
      if (!take(")")) throw new Bad("a bracket is not closed");
      return inner;
    }
    throw new Bad(`unexpected ${tok.v}`);
  }
  function postfix() {
    let node = primary();
    while (take("%")) node = { k: "pct", x: node };
    return node;
  }
  function unary() {
    if (take("-")) return { k: "neg", x: unary() };
    if (take("+")) return unary();
    return postfix();
  }
  const power = binary(unary, ["^"]);
  const product = binary(power, ["*", "/"]);
  const sum = binary(product, ["+", "-"]);
  const join = binary(sum, ["&"]);
  const compare = binary(join, ["=", "<>", "<", ">", "<=", ">="]);

  try {
    const tree = compare();
    if (i < tokens.length) throw new Bad("something is left over");
    return tree;
  } catch {
    return { k: "err", v: VALUE };
  }
}

const parsed = new Map();
/** Formulas repeat down a column and are read on every recompute: keep their trees. */
function tree(src) {
  let node = parsed.get(src);
  if (!node) {
    if (parsed.size > 4000) parsed.clear();
    node = parse(src);
    parsed.set(src, node);
  }
  return node;
}

// ---- values ----------------------------------------------------------------------

const num = (v) => {
  if (isError(v)) return v;
  if (v === null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = numeric(v);
  return n === null ? VALUE : n;
};

const truth = (v) => {
  if (isError(v)) return v;
  if (typeof v === "boolean") return v;
  if (v === null) return false;
  if (typeof v === "number") return v !== 0;
  const text = v.trim().toUpperCase();
  if (text === "TRUE") return true;
  if (text === "FALSE") return false;
  return VALUE;
};

const finite = (n) => (Number.isFinite(n) ? n : VALUE);

const rank = (v) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);

/** Order between two values that are not errors: numbers, then text (case ignored), then TRUE and FALSE. */
export function order(a, b) {
  let x = a;
  let y = b;
  if (x === null && y === null) return 0;
  if (x === null) x = typeof y === "string" ? "" : typeof y === "boolean" ? false : 0;
  if (y === null) y = typeof x === "string" ? "" : typeof x === "boolean" ? false : 0;
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === "number") return x - y;
  if (typeof x === "boolean") return Number(x) - Number(y);
  const p = x.toLowerCase();
  const q = y.toLowerCase();
  return p < q ? -1 : p > q ? 1 : 0;
}

const round = (x, places, mode) => {
  const scale = 10 ** places;
  const scaled = Math.abs(x) * scale;
  // The nudge keeps 1.005 from rounding down because of how it is stored.
  const whole = mode === "up" ? Math.ceil(scaled - 1e-9) : mode === "down" ? Math.floor(scaled + 1e-9) : Math.round(scaled + 1e-9);
  return (Math.sign(x) * whole) / scale;
};

/** The longest condition in which `*` and `?` stand for other characters. */
const WILD_MOST = 255;
/**
 * The work one pass over a workbook may spend fitting texts to conditions with `*` and `?`, in steps of the
 * matcher: about a tenth of a second of it. Past that a condition answers an error, so that no number of
 * long cells and long conditions can hold the page.
 */
export const WILD_WORK = 20_000_000;
/**
 * What one cell read by a formula costs of that same budget: a pass may read about five million cells through
 * its formulas (a full sheet of formulas that each total a column reads one million). Past that a formula is
 * not worked out and answers an error, so that no number of formulas over whole ranges can hold the page.
 */
export const READ_WORK = 4;
/** The pass under way, and the work it has spent: a workbook's values are worked out one pass at a time. @type {{work: number} | null} */
let pass = null;
/**
 * The longest text a formula may make by joining texts (`&`, CONCAT): what a spreadsheet's cell holds. A
 * longer one is an error, so that cells joined to themselves cell after cell cannot double without end.
 */
export const TEXT_MOST = 32_767;

/**
 * Whether a text fits a pattern in which `*` stands for any run of characters and `?` for any one. Only the
 * last star met is ever gone back to, so the work is bounded by the two lengths multiplied, whatever the
 * pattern: it cannot be made to run for longer by how its stars are set.
 * @param {string} pattern @param {string} text
 */
export function wild(pattern, text) {
  let p = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  let steps = 0;
  let fits = true;
  while (t < text.length) {
    steps += 1;
    if (p < pattern.length && pattern[p] === "*") {
      star = p;
      mark = t;
      p += 1;
    } else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p += 1;
      t += 1;
    } else if (star >= 0) {
      p = star + 1;
      mark += 1;
      t = mark;
    } else {
      fits = false;
      break;
    }
  }
  if (pass) pass.work += steps;
  if (!fits) return false;
  while (p < pattern.length && pattern[p] === "*") p += 1;
  return p === pattern.length;
}

/** What a condition such as ">=10", "<>north" or "n*" asks of a cell. */
function matcher(criterion) {
  if (isError(criterion)) return () => false;
  if (typeof criterion !== "string") return (v) => !isError(v) && v !== null && order(v, criterion) === 0;
  const m = /^(<>|<=|>=|=|<|>)?(.*)$/.exec(criterion);
  const op = m[1] || "=";
  const rest = m[2];
  const n = numeric(rest);
  if (n !== null) {
    return (v) => {
      const x = typeof v === "number" ? v : typeof v === "string" ? numeric(v) : null;
      if (x === null) return op === "<>";
      if (op === "=") return x === n;
      if (op === "<>") return x !== n;
      if (op === "<") return x < n;
      if (op === ">") return x > n;
      return op === "<=" ? x <= n : x >= n;
    };
  }
  if (op === "=" || op === "<>") {
    const pattern = rest.toLowerCase();
    // A condition longer than a condition is ever written is compared as it stands, with nothing standing for anything.
    const fits = pattern.length <= WILD_MOST ? (text) => wild(pattern, text) : (text) => text === pattern;
    return (v) => {
      const hit = !isError(v) && fits(plain(v).toLowerCase());
      return op === "=" ? hit : !hit;
    };
  }
  return (v) => {
    if (typeof v !== "string") return false;
    const c = order(v, rest);
    return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
  };
}

/**
 * A block of cells handed to a function.
 * @typedef {{range: true, rows: number, cols: number, get: (r: number, c: number) => Value}} Block
 */
const isBlock = (v) => v !== null && typeof v === "object" && v.range === true;

/** One value from an argument: a block of one cell stands for that cell. */
const one = (v) => (isBlock(v) ? (v.rows === 1 && v.cols === 1 ? v.get(0, 0) : VALUE) : v);

/** Every cell of the arguments, in order: `direct` is false for a value that came from a block. */
function each(args, fn) {
  for (const arg of args) {
    if (isBlock(arg)) {
      for (let r = 0; r < arg.rows; r += 1) for (let c = 0; c < arg.cols; c += 1) fn(arg.get(r, c), false);
    } else fn(arg, true);
  }
}

/** The numbers among the arguments, or the first error. Text and blanks inside a block are passed over. */
function numbers(args) {
  const out = [];
  let bad = null;
  each(args, (v, direct) => {
    if (bad) return;
    if (isError(v)) bad = v;
    else if (typeof v === "number") out.push(v);
    else if (direct) {
      const n = num(v);
      if (isError(n)) bad = n;
      else out.push(n);
    } else if (typeof v === "string") {
      const n = numeric(v);
      if (n !== null) out.push(n);
    }
  });
  return bad || out;
}

const asBlock = (v) => (isBlock(v) ? v : { range: true, rows: 1, cols: 1, get: () => v });

/** The first error among single-valued arguments, or their values. */
function singles(args) {
  const out = args.map(one);
  for (const v of out) if (isError(v)) return v;
  return out;
}

/** A function of numbers: each argument is one number. */
const ofNumbers = (fn, least, most) => (args) => {
  if (args.length < least || args.length > most) return VALUE;
  const values = singles(args);
  if (isError(values)) return values;
  const ns = values.map(num);
  for (const n of ns) if (isError(n)) return n;
  return fn(...ns);
};

/** A function of text: the first argument is text, the rest are numbers. */
const ofText = (fn, least, most) => (args) => {
  if (args.length < least || args.length > most) return VALUE;
  const values = singles(args);
  if (isError(values)) return values;
  const rest = values.slice(1).map(num);
  for (const n of rest) if (isError(n)) return n;
  return fn(plain(values[0]), ...rest);
};

/** A total over a block's cells that pass a condition: SUMIF, COUNTIF, AVERAGEIF. */
function conditional(args, finish) {
  if (args.length < 2 || args.length > 3) return VALUE;
  const tested = asBlock(args[0]);
  const criterion = one(args[1]);
  if (isError(criterion)) return criterion;
  const added = args.length === 3 ? asBlock(args[2]) : tested;
  const passes = matcher(criterion);
  const hits = [];
  for (let r = 0; r < tested.rows; r += 1) {
    // The pass has spent what it may on conditions: this one has no answer.
    if (pass && pass.work > WILD_WORK) return VALUE;
    for (let c = 0; c < tested.cols; c += 1) {
      if (!passes(tested.get(r, c))) continue;
      const v = r < added.rows && c < added.cols ? added.get(r, c) : null;
      if (isError(v)) return v;
      hits.push(v);
    }
  }
  return finish(hits);
}

const onlyNumbers = (values) => values.filter((v) => typeof v === "number");

/** @type {Record<string, (args: Array<Value | Block>) => Value>} */
const CALLS = {
  SUM: (args) => {
    const ns = numbers(args);
    return isError(ns) ? ns : ns.reduce((a, b) => a + b, 0);
  },
  AVERAGE: (args) => {
    const ns = numbers(args);
    if (isError(ns)) return ns;
    return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : DIV0;
  },
  MIN: (args) => {
    const ns = numbers(args);
    return isError(ns) ? ns : ns.length ? Math.min(...ns) : 0;
  },
  MAX: (args) => {
    const ns = numbers(args);
    return isError(ns) ? ns : ns.length ? Math.max(...ns) : 0;
  },
  MEDIAN: (args) => {
    const ns = numbers(args);
    if (isError(ns)) return ns;
    if (!ns.length) return VALUE;
    const sorted = ns.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  },
  COUNT: (args) => {
    let n = 0;
    each(args, (v) => {
      if (typeof v === "number") n += 1;
    });
    return n;
  },
  COUNTA: (args) => {
    let n = 0;
    each(args, (v) => {
      if (v !== null && v !== "") n += 1;
    });
    return n;
  },
  ROUND: ofNumbers((x, places = 0) => round(x, Math.trunc(places), "half"), 1, 2),
  ROUNDUP: ofNumbers((x, places = 0) => round(x, Math.trunc(places), "up"), 1, 2),
  ROUNDDOWN: ofNumbers((x, places = 0) => round(x, Math.trunc(places), "down"), 1, 2),
  INT: ofNumbers((x) => Math.floor(x), 1, 1),
  ABS: ofNumbers((x) => Math.abs(x), 1, 1),
  MOD: ofNumbers((x, y) => (y === 0 ? DIV0 : x - y * Math.floor(x / y)), 2, 2),
  SQRT: ofNumbers((x) => (x < 0 ? VALUE : Math.sqrt(x)), 1, 1),
  POWER: ofNumbers((x, y) => finite(x ** y), 2, 2),
  IF: (args) => {
    if (args.length < 2 || args.length > 3) return VALUE;
    const test = truth(one(args[0]));
    if (isError(test)) return test;
    return test ? one(args[1]) : args.length === 3 ? one(args[2]) : false;
  },
  AND: (args) => {
    let all = true;
    let bad = null;
    each(args, (v, direct) => {
      if (bad || (!direct && (v === null || typeof v === "string"))) return;
      const t = truth(v);
      if (isError(t)) bad = t;
      else if (!t) all = false;
    });
    return bad || all;
  },
  OR: (args) => {
    let any = false;
    let bad = null;
    each(args, (v, direct) => {
      if (bad || (!direct && (v === null || typeof v === "string"))) return;
      const t = truth(v);
      if (isError(t)) bad = t;
      else if (t) any = true;
    });
    return bad || any;
  },
  NOT: (args) => {
    if (args.length !== 1) return VALUE;
    const t = truth(one(args[0]));
    return isError(t) ? t : !t;
  },
  IFERROR: (args) => {
    if (args.length < 1 || args.length > 2) return VALUE;
    const v = one(args[0]);
    return isError(v) ? (args.length === 2 ? one(args[1]) : "") : v;
  },
  SUMIF: (args) => conditional(args, (hits) => onlyNumbers(hits).reduce((a, b) => a + b, 0)),
  COUNTIF: (args) => (args.length === 2 ? conditional(args, (hits) => hits.length) : VALUE),
  AVERAGEIF: (args) =>
    conditional(args, (hits) => {
      const ns = onlyNumbers(hits);
      return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : DIV0;
    }),
  SUMPRODUCT: (args) => {
    if (!args.length) return VALUE;
    const blocks = args.map(asBlock);
    const { rows, cols } = blocks[0];
    if (blocks.some((b) => b.rows !== rows || b.cols !== cols)) return VALUE;
    let total = 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        let product = 1;
        for (const block of blocks) {
          const v = block.get(r, c);
          if (isError(v)) return v;
          product *= typeof v === "number" ? v : 0;
        }
        total += product;
      }
    }
    return total;
  },
  CONCAT: (args) => {
    let text = "";
    let bad = null;
    each(args, (v) => {
      if (isError(v)) bad = bad || v;
      else if (text.length <= TEXT_MOST) text += plain(v);
    });
    return bad || (text.length > TEXT_MOST ? VALUE : text);
  },
  LEN: ofText((s) => s.length, 1, 1),
  TRIM: ofText((s) => s.trim().replace(/\s+/g, " "), 1, 1),
  UPPER: ofText((s) => s.toUpperCase(), 1, 1),
  LOWER: ofText((s) => s.toLowerCase(), 1, 1),
  LEFT: ofText((s, n = 1) => (n < 0 ? VALUE : s.slice(0, n)), 1, 2),
  RIGHT: ofText((s, n = 1) => (n < 0 ? VALUE : n === 0 ? "" : s.slice(-n)), 1, 2),
  MID: ofText((s, start, n) => (start < 1 || n < 0 ? VALUE : s.slice(start - 1, start - 1 + n)), 3, 3),
  VLOOKUP: (args) => {
    if (args.length < 3 || args.length > 4) return VALUE;
    const key = one(args[0]);
    if (isError(key)) return key;
    const table = asBlock(args[1]);
    const column = num(one(args[2]));
    if (isError(column)) return column;
    if (column < 1 || column > table.cols) return REF;
    for (let r = 0; r < table.rows; r += 1) {
      const v = table.get(r, 0);
      if (!isError(v) && v !== null && order(v, key) === 0) return table.get(r, Math.trunc(column) - 1);
    }
    return NA;
  },
  MATCH: (args) => {
    if (args.length < 2 || args.length > 3) return VALUE;
    const key = one(args[0]);
    if (isError(key)) return key;
    const line = asBlock(args[1]);
    if (line.rows !== 1 && line.cols !== 1) return VALUE;
    const length = line.rows * line.cols;
    for (let i = 0; i < length; i += 1) {
      const v = line.rows === 1 ? line.get(0, i) : line.get(i, 0);
      if (!isError(v) && v !== null && order(v, key) === 0) return i + 1;
    }
    return NA;
  },
  INDEX: (args) => {
    if (args.length < 2 || args.length > 3) return VALUE;
    const table = asBlock(args[0]);
    const first = num(one(args[1]));
    const second = args.length === 3 ? num(one(args[2])) : null;
    if (isError(first)) return first;
    if (isError(second)) return second;
    let r = Math.trunc(first) - 1;
    let c = second === null ? 0 : Math.trunc(second) - 1;
    // One index into a single row counts along it.
    if (second === null && table.rows === 1) [r, c] = [0, r];
    if (r < 0 || c < 0 || r >= table.rows || c >= table.cols) return REF;
    return table.get(r, c);
  },
};

/** Every function a formula may call. */
export const FUNCTIONS = Object.freeze(Object.keys(CALLS));
/** The functions the worker is told about when it reaches for one that is not here. */
export const ADVERTISED = Object.freeze([
  "SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "ROUND", "ABS", "IF", "AND", "OR", "NOT", "IFERROR", "SUMIF", "COUNTIF",
]);

/**
 * The functions a formula calls that are not here.
 * @param {string} formula with its leading equals sign
 * @returns {string[]}
 */
export function unknown(formula) {
  const out = [];
  let tokens;
  try {
    tokens = tokenize(String(formula).slice(1));
  } catch {
    return out;
  }
  tokens.forEach((tok, i) => {
    const next = tokens[i + 1];
    const called = next && next.t === "op" && next.v === "(";
    if (tok.t === "name" && called && !CALLS[tok.v] && out.indexOf(tok.v) < 0) out.push(tok.v);
  });
  return out;
}

/**
 * The values of every cell of a set of sheets, worked out as they are asked for and kept, so one pass over
 * a sheet evaluates each formula once. Make a new one after any change.
 * @param {ReadonlyArray<{name: string, cells: Record<string, string | number>}>} sheets
 * @returns {{read: (sheet: string, col: number, row: number) => Value}} `col` and `row` count from 0
 */
export function createValues(sheets) {
  const index = new Map();
  sheets.forEach((sheet, i) => index.set(sheet.name.toLowerCase(), i));
  const known = new Map();
  const busy = new Set();
  const edges = [];
  /** What this pass has spent fitting texts to conditions. */
  const spent = { work: 0 };

  /** The last filled row and column of a sheet: whole-column and whole-row references stop there. */
  function edge(si) {
    if (!edges[si]) {
      let rows = 0;
      let cols = 0;
      for (const key of Object.keys(sheets[si].cells)) {
        const m = /^([A-Z]+)(\d+)$/.exec(key);
        if (!m) continue;
        rows = Math.max(rows, Number(m[2]));
        cols = Math.max(cols, colIndex(m[1]) + 1);
      }
      edges[si] = { rows, cols };
    }
    return edges[si];
  }

  function cell(si, col, row) {
    if (col < 0 || row < 0 || col >= GRID.columns || row >= GRID.rows) return REF;
    const key = colName(col) + (row + 1);
    const id = `${si}!${key}`;
    if (known.has(id)) return known.get(id);
    if (busy.has(id)) return CYCLE;
    const raw = sheets[si].cells[key];
    let v;
    if (raw === undefined || raw === null || raw === "") v = null;
    else if (typeof raw === "string" && raw.length > 1 && raw[0] === "=" && spent.work > WILD_WORK) v = VALUE;
    else if (typeof raw === "string" && raw.length > 1 && raw[0] === "=") {
      busy.add(id);
      const outer = pass;
      pass = spent;
      try {
        v = one(run(tree(raw.slice(1)), si));
      } finally {
        pass = outer;
      }
      busy.delete(id);
    } else v = raw;
    known.set(id, v);
    return v;
  }

  function block(ref, home) {
    const si = ref.sheet === null ? home : index.get(ref.sheet.toLowerCase());
    if (si === undefined) return REF;
    let c1 = Math.min(ref.c1, ref.c2);
    let c2 = Math.max(ref.c1, ref.c2);
    let r1 = Math.min(ref.r1, ref.r2);
    let r2 = Math.max(ref.r1, ref.r2);
    if (c2 >= GRID.columns || r2 >= GRID.rows) return REF;
    if (ref.kind === "cols") [r1, r2] = [0, Math.max(0, edge(si).rows - 1)];
    if (ref.kind === "rows") [c1, c2] = [0, Math.max(0, edge(si).cols - 1)];
    return {
      range: true,
      rows: r2 - r1 + 1,
      cols: c2 - c1 + 1,
      get: (r, c) => {
        spent.work += READ_WORK;
        return cell(si, c1 + c, r1 + r);
      },
    };
  }

  function run(node, home) {
    switch (node.k) {
      case "val":
      case "err":
        return node.v;
      case "ref":
        return block(node.ref, home);
      case "neg": {
        const n = num(one(run(node.x, home)));
        return isError(n) ? n : -n;
      }
      case "pct": {
        const n = num(one(run(node.x, home)));
        return isError(n) ? n : n / 100;
      }
      case "call": {
        const fn = Object.hasOwn(CALLS, node.name) ? CALLS[node.name] : null;
        if (!fn) return NAME;
        return fn(node.args.map((arg) => run(arg, home)));
      }
      default:
        return binary(node.op, one(run(node.a, home)), one(run(node.b, home)));
    }
  }

  function binary(op, a, b) {
    if (isError(a)) return a;
    if (isError(b)) return b;
    if (op === "&") {
      const text = plain(a) + plain(b);
      return text.length > TEXT_MOST ? VALUE : text;
    }
    if (op === "+" || op === "-" || op === "*" || op === "/" || op === "^") {
      const x = num(a);
      if (isError(x)) return x;
      const y = num(b);
      if (isError(y)) return y;
      if (op === "+") return x + y;
      if (op === "-") return x - y;
      if (op === "*") return x * y;
      if (op === "/") return y === 0 ? DIV0 : x / y;
      return finite(x ** y);
    }
    const c = order(a, b);
    if (op === "=") return c === 0;
    if (op === "<>") return c !== 0;
    if (op === "<") return c < 0;
    if (op === ">") return c > 0;
    return op === "<=" ? c <= 0 : c >= 0;
  }

  return {
    read(sheet, col, row) {
      const si = index.get(String(sheet).toLowerCase());
      if (si === undefined) return REF;
      try {
        return cell(si, col, row);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        // Cells that refer to each other deeper than can be followed: each cell on the way has no value.
        for (const id of busy) known.set(id, VALUE);
        busy.clear();
        pass = null;
        return VALUE;
      }
    },
  };
}

// ---- rewriting references ----------------------------------------------------------

const prefix = (sheet) => (sheet === null ? "" : /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet) ? `${sheet}!` : `'${sheet.replace(/'/g, "''")}'!`);

/** @param {RefToken} ref @returns {string} the reference as text */
function spell(ref) {
  const col = (abs, c) => (abs ? "$" : "") + colName(c);
  const row = (abs, r) => (abs ? "$" : "") + (r + 1);
  const { abs } = ref;
  if (ref.kind === "cols") return `${prefix(ref.sheet)}${col(abs.c1, ref.c1)}:${col(abs.c2, ref.c2)}`;
  if (ref.kind === "rows") return `${prefix(ref.sheet)}${row(abs.r1, ref.r1)}:${row(abs.r2, ref.r2)}`;
  const first = col(abs.c1, ref.c1) + row(abs.r1, ref.r1);
  return prefix(ref.sheet) + (ref.single ? first : `${first}:${col(abs.c2, ref.c2)}${row(abs.r2, ref.r2)}`);
}

/**
 * A formula with each reference passed through `fn`, which answers the reference to write in its place, null
 * for one that no longer points anywhere (written `#REF!`), or undefined to leave it as it is.
 * @param {string} formula with its leading equals sign
 * @param {(ref: RefToken) => RefToken | null | undefined} fn
 */
function rewrite(formula, fn) {
  const src = formula.slice(1);
  let tokens;
  try {
    tokens = tokenize(src);
  } catch {
    return formula;
  }
  let out = "";
  let from = 0;
  for (const tok of tokens) {
    if (tok.t !== "ref") continue;
    const next = fn(tok);
    if (next === undefined) continue;
    out += src.slice(from, tok.from) + (next === null ? "#REF!" : spell(next));
    from = tok.to;
  }
  return `=${out}${src.slice(from)}`;
}

/**
 * A formula as it reads when copied `dCol` columns right and `dRow` rows down: relative parts move, parts
 * pinned with `$` stay. A reference that would leave the sheet becomes `#REF!`.
 */
export function shift(formula, dCol, dRow) {
  if (!dCol && !dRow) return formula;
  return rewrite(formula, (ref) => {
    const next = { ...ref };
    if (ref.kind !== "rows") {
      if (!ref.abs.c1) next.c1 += dCol;
      if (!ref.abs.c2) next.c2 += dCol;
    }
    if (ref.kind !== "cols") {
      if (!ref.abs.r1) next.r1 += dRow;
      if (!ref.abs.r2) next.r2 += dRow;
    }
    const out = Math.min(next.c1, next.c2, next.r1, next.r2) < 0 || Math.max(next.c1, next.c2) >= GRID.columns || Math.max(next.r1, next.r2) >= GRID.rows;
    return out ? null : next;
  });
}

/**
 * Where a run of rows or columns `a` to `b` ends up when `count` are put in at `at` (count above 0) or taken
 * out from `at` (count below 0). Null when all of it was taken out.
 * @returns {[number, number] | null}
 */
export function moveSpan(a, b, at, count) {
  if (count >= 0) return [a >= at ? a + count : a, b >= at ? b + count : b];
  const n = -count;
  const first = a < at ? a : a >= at + n ? a - n : at;
  const last = b < at ? b : b >= at + n ? b - n : at - 1;
  return last < first ? null : [first, last];
}

/**
 * A formula after rows or columns were put into, or taken out of, a sheet.
 * @param {string} formula with its leading equals sign
 * @param {string} home the sheet the formula is on
 * @param {{sheet: string, axis: "row" | "col", at: number, count: number}} edit
 */
export function adjust(formula, home, edit) {
  const target = edit.sheet.toLowerCase();
  return rewrite(formula, (ref) => {
    if ((ref.sheet === null ? home : ref.sheet).toLowerCase() !== target) return undefined;
    if ((edit.axis === "row" && ref.kind === "cols") || (edit.axis === "col" && ref.kind === "rows")) return undefined;
    const [lo, hi] = edit.axis === "row" ? ["r1", "r2"] : ["c1", "c2"];
    const flipped = ref[lo] > ref[hi];
    const span = moveSpan(Math.min(ref[lo], ref[hi]), Math.max(ref[lo], ref[hi]), edit.at, edit.count);
    const limit = edit.axis === "row" ? GRID.rows : GRID.columns;
    if (!span || span[1] >= limit) return null;
    return { ...ref, [lo]: flipped ? span[1] : span[0], [hi]: flipped ? span[0] : span[1] };
  });
}

/**
 * A formula after a sheet was renamed (`to` is its new name) or deleted (`to` is null).
 * @param {string} formula with its leading equals sign
 */
export function resheet(formula, from, to) {
  const target = from.toLowerCase();
  return rewrite(formula, (ref) => {
    if (ref.sheet === null || ref.sheet.toLowerCase() !== target) return undefined;
    return to === null ? null : { ...ref, sheet: to };
  });
}
