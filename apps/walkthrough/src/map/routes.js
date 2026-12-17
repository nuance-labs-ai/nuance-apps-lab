/**
 * The routes of a map's links, across a picture whose parts and areas are
 * already in their places.
 *
 * A route is found on a grid of lines: tracks in every strip of free room
 * (the gap between two rows of areas, the gutter between two columns of an
 * area, the room beside an area), the middles of the parts, and a few places
 * beside each middle where a link may meet a part. On that grid a link takes
 * the way that costs least. Every bend costs, and so does every crossing; no
 * way runs through a part, along another link, or through an area that
 * neither of its ends stands in.
 *
 * Links that leave one part may share their first stretch and fork, and
 * links that reach one part may come together and share their last: a
 * stretch is only ever shared by links with that part in common, so what
 * reads as one line leaving a part is one part's doing. A link forks or
 * joins only where no link with neither end in common with it bends: two
 * such corners on one point would read as those two links joined. Two
 * links that join the same two parts in opposite directions are one line,
 * routed once, and no other link runs along it. No link runs along an
 * area's edge, where it would read as part of the edge.
 *
 * The links that can run straight are put down first, so no other link takes
 * the line they need; the rest follow, the calmest first, and each that bends
 * is then found once more with the others in place. A link that finds no way
 * that keeps every rule runs where it can, and says so (`sound`), so the
 * picture can be made again with more room.
 *
 * Nothing here knows about the page, and the same picture always gives the
 * same routes.
 */

/** What a route pays, in pixels of length: for a bend, for crossing another link, for running over an area's name. */
const BEND = 200;
const CROSS = 400;
const NAME = 600;
/** The room a link keeps from an area's name. */
const NAME_ROOM = 5;
/** What it pays for running where a walkthrough's badges stand, over the upper left corner of a part. */
const BADGES = 150;
/** The room those badges take: three at most, half outside the card. */
export const BADGE_RUN = { left: 11, right: 65, over: 13 };
/** What it pays where nothing clear is left: through an area that is not its own or along an area's edge, along another link, a bend on a bend. */
const FOREIGN = 500;
const OVER = 1500;
const TOUCH = 200;
/** How near an area's edge a line that runs along it reads as part of the edge. */
const RIM = 4;
/** How far from the middle of a part's side a link costs as much as a pixel of length. */
const OFF = 2;
/** What a link pays for meeting a part on the side that faces away from where it leads; half of it for a side that faces across. */
const AWAY = 40;
/** What a pixel costs on a stretch another link has already drawn: the ink is there, the eye still follows it. */
const SHARED = 0.3;
/** What a link pays for a place of its own on a part's side, where it could have shared one: each is one more line to read. */
const PORT = 40;
/** How much dearer a pixel is hard against a part: a route runs there only where nothing wider is open. */
const SNUG = 3;
/** How much dearer a pixel is in a strip with no room to spare on either side of its one track. */
const TIGHT = 2.5;
/** How much dearer a pixel is inside an area than between them: a long run belongs in the room between the areas. */
const INSIDE = 1.25;
/** How many times every route that bends is taken up and found again, once all are down. */
const PASSES = 1;
/** The most tracks a strip of free room has on each side of its middle one. */
const TRACKS = 5;
/** How many states a search looks at before it settles for what it has found. */
const LOOKS = 6000;

/** The four ways a route can head, and the way back. */
const RIGHT = 0;
const DOWN = 1;
const LEFT = 2;
const UP = 3;
const back = (way) => way ^ 2;

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {{x: number, y: number, width: number, height: number}} Rect
 * @typedef {object} Standing a picture before its links are drawn
 * @property {Map<string, Rect & {kind: string, zone: string|null}>} parts each part's place, with the area it stands in
 * @property {(Rect & {id: string, name: Rect})[]} areas each area's box, and the room its name takes in it
 * @property {{from: string, to: string}[]} links
 * @property {number} width
 * @property {number} height
 * @property {boolean} narrow whether the gutters are a narrow board's: the routes keep less room from what they pass
 * @typedef {{p: Point, q: Point, last: boolean}} Run a straight stretch of a route that no other link shares;
 *   `last` says it is the one that reaches the part
 */

/** Whether two boxes share any room, with `by` to spare between them. */
export const meet = (a, b, by = 0) => a.x < b.x + b.width + by && b.x < a.x + a.width + by && a.y < b.y + b.height + by && b.y < a.y + a.height + by;

// ───────────── the grid ─────────────

/** Lines across one axis, none nearer than `apart` to another: the first of two that are takes the place. */
function lined(apart) {
  const list = [];
  return {
    add(at, toll = 1) {
      const line = Math.round(at);
      const near = list.find((one) => Math.abs(one.at - line) < apart);
      if (near) near.toll = Math.min(near.toll, toll);
      else list.push({ at: line, toll });
    },
    done: () => list.sort((a, b) => a.at - b.at),
  };
}

/**
 * The tracks of a strip of free room: one down its middle, and more beside it, `step` apart, while they keep
 * `edge` from the strip's sides, `TRACKS` to a side at most. A strip much broader than its tracks has two more
 * against each side, since what runs through it comes from one side or the other. A strip too tight to keep
 * `edge` costs more to run in.
 *
 * @returns {{at: number, toll: number}[]}
 */
function tracks(lo, hi, step, edge) {
  const size = hi - lo;
  const middle = (lo + hi) / 2;
  if (size < 2 * edge) return [{ at: middle, toll: size < 2 * edge - 2 ? TIGHT : 1.2 }];
  const most = Math.min(TRACKS, Math.floor((size / 2 - edge) / step));
  const found = [{ at: middle, toll: 1 }];
  for (let k = 1; k <= most; k++) found.push({ at: middle - k * step, toll: 1 + k * 0.02 }, { at: middle + k * step, toll: 1 + k * 0.02 });
  if (size > 2 * (edge + (most + 2) * step)) {
    for (let k = 0; k < 2; k++) found.push({ at: lo + edge + 2 + k * step, toll: 1.02 }, { at: hi - edge - 2 - k * step, toll: 1.02 });
  }
  return found;
}

/** The gaps between intervals `[lo, hi]` along one axis, inside `[from, to]`: the two at the ends as well. */
function gaps(spans, from, to) {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const found = [];
  let reach = from;
  for (const [lo, hi] of sorted) {
    if (lo > reach) found.push([reach, lo]);
    reach = Math.max(reach, hi);
  }
  if (to > reach) found.push([reach, to]);
  return found;
}

/**
 * The grid for one picture: its lines, which stretches of them are free, and what each costs to run along.
 *
 * @param {Standing} made
 * @param {{from: string, to: string}[]} wanted the links that will be routed
 */
function charted(made, wanted) {
  const slim = made.narrow;
  // `clear` is the least room a route keeps from a part, and under `snug` it pays for running so close; `near`
  // is the room it keeps from an area it does not end in; `apart` is the least between two lines of the grid;
  // a strip's tracks stand `step` apart and `edge` from its sides.
  const rule = slim ? { clear: 4, snug: 4, near: 3, apart: 5, step: 6, edge: 4, port: 14, inset: 10 } : { clear: 6, snug: 10, near: 8, apart: 8, step: 8, edge: 10, port: 14, inset: 10 };
  const parts = [...made.parts.values()];
  const xs = lined(rule.apart);
  const ys = lined(rule.apart);
  /** Along its top and bottom a part is met inside its corners; a thing's ends are round, so further in. */
  const reach = (part, across) => {
    const inset = part.kind === "thing" ? Math.max(rule.inset, part.height / 2) : rule.inset;
    return across ? [part.x + Math.min(inset, part.width / 2), part.x + part.width - Math.min(inset, part.width / 2)] : [part.y + Math.min(rule.inset, part.height / 2), part.y + part.height - Math.min(rule.inset, part.height / 2)];
  };

  // The free room first, since a later line gives way to an earlier one and a strip may have room for one
  // track only. Inside an area, where the room is least: the gutters between its columns and its rows, and
  // the room along its sides.
  const lay = (lines, lo, hi) => tracks(lo, hi, rule.step, rule.edge).forEach((track) => lines.add(track.at, track.toll));
  for (const area of made.areas) {
    const own = parts.filter((part) => part.zone === area.id);
    for (const [lo, hi] of gaps(own.map((part) => [part.x, part.x + part.width]), area.x, area.x + area.width)) lay(xs, lo, hi);
    for (const [lo, hi] of gaps(own.map((part) => [part.y, part.y + part.height]), area.y, area.y + area.height)) lay(ys, lo, hi);
  }
  // Then between two rows of seats, and beside the seats of each row.
  const seats = [...made.areas, ...parts.filter((part) => !part.zone)];
  const rows = [];
  for (const seat of [...seats].sort((a, b) => a.y - b.y)) {
    const last = rows[rows.length - 1];
    if (last && seat.y < last.bottom) {
      last.seats.push(seat);
      last.bottom = Math.max(last.bottom, seat.y + seat.height);
    } else rows.push({ top: seat.y, bottom: seat.y + seat.height, seats: [seat] });
  }
  rows.slice(1).forEach((row, at) => lay(ys, rows[at].bottom, row.top));
  for (const row of rows) {
    for (const [lo, hi] of gaps(row.seats.map((seat) => [seat.x, seat.x + seat.width]), 0, made.width)) if (hi - lo >= 6) lay(xs, lo, hi);
  }

  // The middles of the parts: a link that meets a part there is the calmest.
  for (const part of parts) {
    xs.add(part.x + part.width / 2);
    ys.add(part.y + part.height / 2);
  }
  // Where two linked parts face each other, a line both can be met on: that link can run straight.
  for (const link of wanted) {
    const [a, b] = [made.parts.get(link.from), made.parts.get(link.to)];
    for (const across of [true, false]) {
      const [[alo, ahi], [blo, bhi]] = [reach(a, across), reach(b, across)];
      const [lo, hi] = [Math.max(alo, blo), Math.min(ahi, bhi)];
      if (lo > hi) continue;
      const [am, bm] = across ? [a.x + a.width / 2, b.x + b.width / 2] : [a.y + a.height / 2, b.y + b.height / 2];
      (across ? xs : ys).add(am >= lo && am <= hi ? am : bm >= lo && bm <= hi ? bm : (lo + hi) / 2);
    }
  }
  // Beside the middle, for a part that more than one link meets on one side.
  for (const part of parts) {
    for (const across of [true, false]) {
      const [lo, hi] = reach(part, across);
      const middle = across ? part.x + part.width / 2 : part.y + part.height / 2;
      const step = Math.min(rule.port, Math.floor(middle - lo));
      if (step < 8) continue;
      for (let k = 1; middle - k * step >= lo - 0.5 && k <= 2; k++) {
        (across ? xs : ys).add(middle - k * step);
        (across ? xs : ys).add(middle + k * step);
      }
    }
  }

  const [cols, lines] = [xs.done(), ys.done()];
  const [nx, ny] = [cols.length, lines.length];
  const xAt = cols.map((line) => line.at);
  const yAt = lines.map((line) => line.at);
  // An edge runs from a node to the next one right of it (`h`) or below it (`v`), and is named by that node.
  const edges = () => ({ cost: new Float64Array(nx * ny).fill(Infinity), area: new Int8Array(nx * ny).fill(-1), name: new Uint8Array(nx * ny), rim: new Uint8Array(nx * ny), use: new Uint8Array(nx * ny), who: new Map() });
  const [h, v] = [edges(), edges()];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (ix + 1 < nx) h.cost[iy * nx + ix] = (xAt[ix + 1] - xAt[ix]) * lines[iy].toll;
      if (iy + 1 < ny) v.cost[iy * nx + ix] = (yAt[iy + 1] - yAt[iy]) * cols[ix].toll;
    }
  }
  /** Runs `mark` on every edge that touches the inside of a box. */
  const within = (box, by, mark) => {
    const [x0, x1, y0, y1] = [box.x - by, box.x + box.width + by, box.y - by, box.y + box.height + by];
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const at = iy * nx + ix;
        if (ix + 1 < nx && yAt[iy] > y0 && yAt[iy] < y1 && xAt[ix] < x1 && xAt[ix + 1] > x0) mark(h, at);
        if (iy + 1 < ny && xAt[ix] > x0 && xAt[ix] < x1 && yAt[iy] < y1 && yAt[iy + 1] > y0) mark(v, at);
      }
    }
  };
  for (const part of parts) {
    within({ x: part.x - BADGE_RUN.left, y: part.y - BADGE_RUN.over, width: BADGE_RUN.left + Math.min(BADGE_RUN.right, part.width), height: BADGE_RUN.over }, 0, (edge, at) => (edge.cost[at] += BADGES));
    // Running along a part's side, hard against it, is dear; coming straight out of it is not.
    const [over, under] = [{ x: part.x, y: part.y - rule.snug, width: part.width, height: rule.snug }, { x: part.x, y: part.y + part.height, width: part.width, height: rule.snug }];
    const [before, after] = [{ x: part.x - rule.snug, y: part.y, width: rule.snug, height: part.height }, { x: part.x + part.width, y: part.y, width: rule.snug, height: part.height }];
    for (const band of [over, under]) within(band, 0, (edge, at) => edge === h && (edge.cost[at] *= SNUG));
    for (const band of [before, after]) within(band, 0, (edge, at) => edge === v && (edge.cost[at] *= SNUG));
    within(part, rule.clear, (edge, at) => (edge.cost[at] = Infinity));
  }
  made.areas.forEach((area, index) => {
    within(area, 0, (edge, at) => (edge.cost[at] *= INSIDE));
    within(area, rule.near, (edge, at) => (edge.area[at] = index));
    within(area.name, NAME_ROOM, (edge, at) => (edge.name[at] = 1));
    // The stretches that run along one of the area's four edges, on it or hard by it. One that crosses an edge is none of them.
    for (const y of [area.y, area.y + area.height]) within({ x: area.x, y, width: area.width, height: 0 }, RIM, (edge, at) => edge === h && (edge.rim[at] = 1));
    for (const x of [area.x, area.x + area.width]) within({ x, y: area.y, width: 0, height: area.height }, RIM, (edge, at) => edge === v && (edge.rim[at] = 1));
  });
  return { rule, nx, ny, xAt, yAt, h, v, bends: new Uint8Array(nx * ny), reach };
}

// ───────────── routes ─────────────

/** A heap of states by what it cost to reach them, the least first; `least` is the cost of the state last taken. */
function heaped() {
  const costs = [];
  const states = [];
  return {
    least: 0,
    get size() {
      return costs.length;
    },
    push(cost, state) {
      let at = costs.length;
      costs.push(cost);
      states.push(state);
      while (at > 0) {
        const up = (at - 1) >> 1;
        if (costs[up] <= cost) break;
        [costs[at], states[at]] = [costs[up], states[up]];
        at = up;
      }
      [costs[at], states[at]] = [cost, state];
    },
    pop() {
      const top = states[0];
      this.least = costs[0];
      const cost = costs.pop();
      const state = states.pop();
      const size = costs.length;
      if (size === 0) return top;
      let at = 0;
      for (;;) {
        let low = 2 * at + 1;
        if (low >= size) break;
        if (low + 1 < size && costs[low + 1] < costs[low]) low += 1;
        if (costs[low] >= cost) break;
        [costs[at], states[at]] = [costs[low], states[low]];
        at = low;
      }
      [costs[at], states[at]] = [cost, state];
      return top;
    },
  };
}

/**
 * Every wanted link's route across one picture.
 *
 * @param {Standing} made
 * @param {number[]} wanted the links to route, by their place in `made.links`
 * @returns {Map<number, {points: Point[], runs: Run[], sound: boolean, twin: number|null}>} each link's corners,
 *   from the edge of the part it leaves to the edge of the part it reaches; the straight stretches that are its
 *   own; whether it found a way that keeps every rule (`false` where the picture had no room, and it runs
 *   where it could); and the link it shares its line with, if one comes back the other way
 */
export function routed(made, wanted) {
  const found = new Map();
  if (wanted.length === 0) return found;
  const links = made.links;
  // Two links that join the same two parts in opposite directions are one line: the earlier one is routed, and
  // the later one takes its route back to front. No other link runs along such a line.
  const lineOf = new Map();
  const twinned = new Set();
  const first = new Map();
  for (const index of wanted) {
    const { from, to } = links[index];
    const back = first.get(`${to}\n${from}`);
    if (back !== undefined && !twinned.has(back)) {
      lineOf.set(index, back);
      twinned.add(back);
    } else if (!first.has(`${from}\n${to}`)) first.set(`${from}\n${to}`, index);
  }
  const drawn = wanted.filter((index) => !lineOf.has(index));
  const grid = charted(made, drawn.map((index) => links[index]));
  const { rule, nx, ny, xAt, yAt, h, v, bends } = grid;
  const zones = made.areas.map((area) => area.id);
  const lead = made.narrow ? { out: 4, in: 5 } : { out: 6, in: 14 };
  const others = (part) => [...made.parts.values()].filter((other) => other !== part);

  /** The edge between two nodes that stand side by side on the grid, and the way from the first to the second. */
  const between = (a, b) => (b === a + 1 ? [h, a, RIGHT] : b === a - 1 ? [h, b, LEFT] : b === a + nx ? [v, a, DOWN] : [v, b, UP]);
  /** The edge that leaves a node one way, or `null` at the grid's edge. */
  const leaving = (node, way) => {
    const [ix, iy] = [node % nx, (node / nx) | 0];
    if (way === RIGHT) return ix + 1 < nx ? [h, node, node + 1] : null;
    if (way === LEFT) return ix > 0 ? [h, node - 1, node - 1] : null;
    if (way === DOWN) return iy + 1 < ny ? [v, node, node + nx] : null;
    return iy > 0 ? [v, node - nx, node - nx] : null;
  };

  /**
   * Where a part can be met: on each line that crosses one of its sides inside its corners, with the stretch
   * that leads straight out from there to the first place a route may turn.
   */
  const meets = new Map();
  const portsOf = (id) => {
    if (meets.has(id)) return meets.get(id);
    const part = made.parts.get(id);
    const rest = others(part);
    const ports = [];
    const [cx, cy] = [part.x + part.width / 2, part.y + part.height / 2];
    /** The stub from a side out along one line to the first node at least `far` away, if nothing stands in it. */
    const stub = (way, line, far) => {
      const upright = way === DOWN || way === UP;
      const side = way === RIGHT ? part.x + part.width : way === LEFT ? part.x : way === DOWN ? part.y + part.height : part.y;
      const along = upright ? yAt : xAt;
      const step = way === RIGHT || way === DOWN ? 1 : -1;
      // The line inside the part nearest that side, where the stub's own stretch of the grid starts.
      let inner = -1;
      for (let at = 0; at < along.length; at++) if ((step > 0 ? along[at] <= side : along[at] >= side) && (inner < 0 || step > 0 === along[at] > along[inner])) inner = at;
      if (inner < 0) return null;
      const used = [];
      for (let at = inner; at + step >= 0 && at + step < along.length; at += step) {
        const next = at + step;
        used.push(upright ? [v, Math.min(at, next) * nx + line] : [h, line * nx + Math.min(at, next)]);
        if (Math.abs(along[next] - side) < far) continue;
        const end = upright ? { x: xAt[line], y: along[next] } : { x: along[next], y: yAt[line] };
        const from = upright ? { x: xAt[line], y: side } : { x: side, y: yAt[line] };
        const run = { x: Math.min(from.x, end.x), y: Math.min(from.y, end.y), width: Math.abs(end.x - from.x), height: Math.abs(end.y - from.y) };
        if (rest.some((other) => meet(run, other, rule.clear))) return null;
        const named = made.areas.some((area) => meet(run, area.name, NAME_ROOM));
        // Out of the top of a part near its left corner, it would stand behind the part's badges.
        const badged = way === UP && xAt[line] <= part.x + Math.min(BADGE_RUN.right, part.width);
        const span = Math.abs(along[next] - side);
        return { node: upright ? next * nx + line : line * nx + next, span, length: span + (named ? NAME : 0) + (badged ? BADGES : 0), edges: used, from, named };
      }
      return null;
    };
    for (const upright of [true, false]) {
      const [lo, hi] = grid.reach(part, upright);
      const along = upright ? xAt : yAt;
      const middle = upright ? cx : cy;
      for (let line = 0; line < along.length; line++) {
        if (along[line] < lo - 0.5 || along[line] > hi + 0.5) continue;
        for (const way of upright ? [DOWN, UP] : [RIGHT, LEFT]) {
          // A stretch as long as a head needs, where the room is there; else as far as the nearest track.
          const [out, into] = [stub(way, line, lead.out) ?? stub(way, line, rule.clear), stub(way, line, lead.in) ?? stub(way, line, rule.clear)];
          if (out || into) ports.push({ way, off: Math.abs(along[line] - middle) / OFF, out, into });
        }
      }
    }
    meets.set(id, ports);
    return ports;
  };

  const routes = new Map();
  const users = (edge, at) => edge.who.get(at) ?? [];
  /** The links that bend at each node. */
  const turners = new Map();
  /** Counts a route in, or out, on every edge it runs along and every node it bends at. */
  const count = (index, route, by) => {
    const mark = (edge, at) => {
      edge.use[at] += by;
      const who = users(edge, at);
      if (by > 0) edge.who.set(at, [...who, index]);
      else edge.who.set(at, who.filter((other) => other !== index));
    };
    for (const [edge, at] of route.startEdges) mark(edge, at);
    for (const [edge, at] of route.endEdges) mark(edge, at);
    let way = route.startWay;
    route.nodes.forEach((node, at) => {
      const next = at + 1 < route.nodes.length ? between(node, route.nodes[at + 1]) : null;
      if (next) mark(next[0], next[1]);
      const onward = next ? next[2] : route.endWay;
      if (onward !== way) {
        bends[node] += by;
        const who = turners.get(node) ?? [];
        turners.set(node, by > 0 ? [...who, index] : who.filter((other) => other !== index));
      }
      way = onward;
    });
  };
  /** The nodes of a route that another link from the same part may leave it at: while every edge behind is shared only with such links. */
  const trunk = (route, kin) => {
    if (!route.startEdges.every(([edge, at]) => users(edge, at).every(kin))) return [];
    const nodes = [0];
    for (let at = 1; at < route.nodes.length; at++) {
      const [edge, id] = between(route.nodes[at - 1], route.nodes[at]);
      if (!users(edge, id).every(kin)) break;
      nodes.push(at);
    }
    return nodes;
  };
  /** The nodes of a route that another link to the same part may join it at: while every edge ahead is shared only with such links. */
  const tail = (route, kin) => {
    if (!route.endEdges.every(([edge, at]) => users(edge, at).every(kin))) return [];
    const nodes = [route.nodes.length - 1];
    for (let at = route.nodes.length - 2; at >= 0; at--) {
      const [edge, id] = between(route.nodes[at], route.nodes[at + 1]);
      if (!users(edge, id).every(kin)) break;
      nodes.push(at);
    }
    return nodes;
  };

  const at = (node) => ({ x: xAt[node % nx], y: yAt[(node / nx) | 0] });
  /**
   * A route with what a link that shares some of it is charged for: `far[k]` is how far its node `k` is from
   * where it starts, and `turns[k]` how many of its bends lie before that node.
   */
  const shaped = (route) => {
    const far = [route.startSpan];
    const turns = [0];
    let way = route.startWay;
    route.nodes.forEach((node, k) => {
      const next = k + 1 < route.nodes.length ? route.nodes[k + 1] : -1;
      const onward = next < 0 ? route.endWay : between(node, next)[2];
      turns.push(turns[k] + (onward === way ? 0 : 1));
      if (next >= 0) far.push(far[k] + Math.abs(at(next).x - at(node).x) + Math.abs(at(next).y - at(node).y));
      way = onward;
    });
    return { ...route, far, turns, length: far[far.length - 1] + route.endSpan };
  };
  /** What a link pays for meeting `part` on the side that looks `way`, by how far that side faces from `other`. */
  const lean = (part, other, way) => {
    const [dx, dy] = [other.x + other.width / 2 - part.x - part.width / 2, other.y + other.height / 2 - part.y - part.height / 2];
    const toward = (way === RIGHT ? dx : way === LEFT ? -dx : way === DOWN ? dy : -dy) / (Math.hypot(dx, dy) || 1);
    return ((1 - toward) * AWAY) / 2;
  };

  const best = new Float64Array(nx * ny * 4);
  const prior = new Int32Array(nx * ny * 4);
  /** For each node, which of a search's lists of ends it has, or -1. */
  const ends = new Int32Array(nx * ny).fill(-1);
  const NONE = [];

  /**
   * The cheapest way for one link, given the routes that are down. `strict` keeps it off other links and out
   * of other areas; without it those cost dearly instead, so a way is found wherever the grid joins up.
   */
  function search(index, strict) {
    const link = links[index];
    const [a, b] = [made.parts.get(link.from), made.parts.get(link.to)];
    const [homeA, homeB] = [zones.indexOf(a.zone), zones.indexOf(b.zone)];
    best.fill(Infinity);
    prior.fill(-1);
    const heap = heaped();
    const starts = [];
    const single = !twinned.has(index);
    /** Where the links to the same part already run, as one box, and the least it costs to join one of them. */
    const joins = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, least: Infinity };
    /**
     * The least a way on from a state can still cost: as the crow walks to the part, or to a link it may join,
     * and the fewest bends that bring a route heading that way into the part.
     */
    const [west, east, north, south] = [b.x, b.x + b.width, b.y, b.y + b.height];
    const ahead = (state) => {
      const node = state >> 2;
      const way = state & 3;
      const x = xAt[node % nx];
      const y = yAt[(node / nx) | 0];
      const before = west - x;
      const after = x - east;
      const over = north - y;
      const under = y - south;
      let far = (before > 0 ? before : after > 0 ? after : 0) + (over > 0 ? over : under > 0 ? under : 0);
      if (joins.least !== Infinity) {
        const near = (joins.x0 > x ? joins.x0 - x : x > joins.x1 ? x - joins.x1 : 0) + (joins.y0 > y ? joins.y0 - y : y > joins.y1 ? y - joins.y1 : 0) + joins.least;
        if (near < far) far = near;
      }
      // Straight on where the part lies dead ahead; one bend where it lies ahead and to a side; two otherwise.
      const level = way === RIGHT || way === LEFT;
      const beside = level ? over > 0 || under > 0 : before > 0 || after > 0;
      const front = way === RIGHT ? before : way === LEFT ? after : way === DOWN ? over : under;
      const behind = way === RIGHT ? after : way === LEFT ? before : way === DOWN ? under : over;
      return far + (!beside && front >= 0 ? 0 : beside && behind <= 0 ? BEND : 2 * BEND);
    };
    /** What it costs to run along one edge, or `Infinity` where the link may not. */
    const toll = (edge, at) => {
      let cost = edge.cost[at];
      if (cost === Infinity) return cost;
      // Not through an area that neither end stands in; and a link inside one area does not leave it.
      const area = edge.area[at];
      if (area >= 0 ? area !== homeA && area !== homeB : homeA >= 0 && homeA === homeB) {
        if (strict) return Infinity;
        cost += FOREIGN;
      }
      if (edge.use[at] > 0) {
        if (strict) return Infinity;
        cost += OVER;
      }
      if (edge.name[at]) {
        if (strict) return Infinity;
        cost += NAME;
      }
      if (edge.rim[at]) {
        if (strict) return Infinity;
        cost += FOREIGN;
      }
      return cost;
    };
    const reach = (state, cost, from) => {
      if (cost >= best[state]) return;
      best[state] = cost;
      prior[state] = from;
      heap.push(cost + ahead(state), state);
    };
    const free = (stub) => stub.edges.every(([edge, at]) => edge.use[at] === 0);
    /** Whether a link with neither end in common with this one bends at a node: to fork or join there would read as those two joined. */
    const strange = (node) => (turners.get(node) ?? []).some((other) => links[other].from !== link.from && links[other].to !== link.to);

    let done = null;
    // It ends at one of the other part's sides, or where a link to the same part already runs.
    const goals = [];
    const goal = (node, one) => {
      if (ends[node] < 0) ends[node] = goals.push([]) - 1;
      goals[ends[node]].push(one);
    };
    const goalsAt = (node) => (ends[node] < 0 ? NONE : goals[ends[node]]);
    for (const port of portsOf(link.to)) {
      if (!port.into || (strict && (!free(port.into) || port.into.named))) continue;
      goal(port.into.node, { port, way: back(port.way), cost: PORT + port.into.length + port.off + lean(b, a, port.way) + (free(port.into) ? 0 : OVER) });
    }
    for (const [other, route] of routes) {
      if (!single || other === index || twinned.has(other) || links[other].to !== link.to) continue;
      for (const at of tail(route, (user) => !twinned.has(user) && links[user].to === link.to)) {
        const onward = at + 1 < route.nodes.length ? between(route.nodes[at], route.nodes[at + 1])[2] : route.endWay;
        const shared = (route.length - route.far[at]) * SHARED + (route.turns[route.nodes.length] - route.turns[at + 1]) * BEND + route.endOff + lean(b, a, back(route.endWay));
        goal(route.nodes[at], { join: route, at, way: onward, cost: shared });
        const [x, y] = [xAt[route.nodes[at] % nx], yAt[(route.nodes[at] / nx) | 0]];
        Object.assign(joins, { x0: Math.min(joins.x0, x), x1: Math.max(joins.x1, x), y0: Math.min(joins.y0, y), y1: Math.max(joins.y1, y), least: Math.min(joins.least, shared) });
      }
    }

    // It starts at one of its own part's sides, or where a link from the same part already runs.
    for (const port of portsOf(link.from)) {
      if (!port.out || (strict && (!free(port.out) || port.out.named))) continue;
      const cost = PORT + port.out.length + port.off + lean(a, b, port.way) + (free(port.out) ? 0 : OVER);
      reach(port.out.node * 4 + port.way, cost, -2 - (starts.push({ port }) - 1));
    }
    for (const [other, route] of routes) {
      if (!single || other === index || twinned.has(other) || links[other].from !== link.from) continue;
      for (const at of trunk(route, (user) => !twinned.has(user) && links[user].from === link.from)) {
        const node = route.nodes[at];
        const arrived = at === 0 ? route.startWay : between(route.nodes[at - 1], node)[2];
        const from = -2 - (starts.push({ fork: route, at }) - 1);
        // What the shared stretch costs the link: its bends in full, since the eye follows them, and its length in part.
        const shared = route.far[at] * SHARED + route.turns[at] * BEND + route.startOff + lean(a, b, route.startWay);
        // It leaves the shared stretch with a bend only where no stranger bends too.
        const turn = strange(node) ? (strict ? Infinity : BEND + TOUCH) : BEND;
        // Where the shared stretch itself reaches the other part's side, the link is done: its last stretch is its own.
        for (const one of goalsAt(node)) {
          if (!one.port || arrived === back(one.way)) continue;
          const total = shared + one.cost + (arrived === one.way ? 0 : turn);
          if (total !== Infinity && (!done || total < done.cost)) done = { cost: total, state: from, goal: one };
        }
        for (let way = 0; way < 4; way++) {
          if (way === back(arrived)) continue;
          const edge = leaving(node, way);
          if (!edge) continue;
          const cost = toll(edge[0], edge[1]) + (way === arrived ? 0 : turn);
          if (cost !== Infinity) reach(edge[2] * 4 + way, shared + cost, from);
        }
      }
    }

    /** Takes a route one edge on from `state`: from `node` heading `way`, along the edge `at` of `edge`, to `to` heading `next`. */
    const step = (edge, at, to, next, state, node, way, cost, crossed) => {
      let toll = edge.cost[at];
      if (toll === Infinity) return;
      // Not through an area that neither end stands in; and a link inside one area does not leave it.
      const area = edge.area[at];
      if (area >= 0 ? area !== homeA && area !== homeB : homeA >= 0 && homeA === homeB) {
        if (strict) return;
        toll += FOREIGN;
      }
      if (edge.use[at] > 0) {
        if (strict) return;
        toll += OVER;
      }
      if (edge.name[at]) {
        if (strict) return;
        toll += NAME;
      }
      if (edge.rim[at]) {
        if (strict) return;
        toll += FOREIGN;
      }
      if (next !== way) {
        if (bends[node] > 0) {
          if (strict) return;
          toll += TOUCH;
        }
        toll += BEND;
      } else if (crossed) toll += CROSS;
      reach(to * 4 + next, cost + toll, state);
    };
    // After `LOOKS` states the search settles for the best way it has: looking further costs more than the
    // picture has time for. One that must keep every rule and has found no way by then gives up, and the link
    // runs where it can.
    let looks = LOOKS;
    while (heap.size > 0 && (looks-- > 0 || (!strict && !done))) {
      const state = heap.pop();
      if (done && heap.least >= done.cost) break;
      const node = state >> 2;
      const way = state & 3;
      const cost = best[state];
      if (heap.least > cost + ahead(state) + 1e-6) continue;
      if (ends[node] >= 0) {
        for (const one of goals[ends[node]]) {
          if (way === back(one.way)) continue;
          const turns = way !== one.way;
          // Coming in to a part's side it turns like any other bend; turning on to a link it joins is where the
          // two meet, and no stranger may bend there too.
          const touched = turns && (one.port ? bends[node] > 0 : strange(node));
          if (touched && strict) continue;
          const total = cost + one.cost + (turns ? BEND + (touched ? TOUCH : 0) : 0);
          if (!done || total < done.cost) done = { cost: total, state, goal: one };
        }
      }
      const ix = node % nx;
      const iy = (node / nx) | 0;
      // Straight over a node where another link runs across is a crossing.
      const across = iy > 0 && iy + 1 < ny && v.use[node - nx] > 0 && v.use[node] > 0;
      const along = ix > 0 && ix + 1 < nx && h.use[node - 1] > 0 && h.use[node] > 0;
      if (way !== LEFT && ix + 1 < nx) step(h, node, node + 1, RIGHT, state, node, way, cost, across);
      if (way !== UP && iy + 1 < ny) step(v, node, node + nx, DOWN, state, node, way, cost, along);
      if (way !== RIGHT && ix > 0) step(h, node - 1, node - 1, LEFT, state, node, way, cost, across);
      if (way !== DOWN && iy > 0) step(v, node - nx, node - nx, UP, state, node, way, cost, along);
    }
    for (const one of goals) for (const held of one) ends[held.port ? held.port.into.node : held.join.nodes[held.at]] = -1;
    if (!done) return null;

    const own = [];
    let state = done.state;
    for (; state >= 0; state = prior[state]) own.unshift(state >> 2);
    const start = starts[-2 - state];
    const { port: left, fork } = starts[-2 - state];
    const head = left
      ? { nodes: own, start: left.out.from, startWay: left.way, startEdges: left.out.edges, startSpan: left.out.span, startOff: left.off }
      : { nodes: [...fork.nodes.slice(0, starts[-2 - state].at + 1), ...own], start: fork.start, startWay: fork.startWay, startEdges: fork.startEdges, startSpan: fork.startSpan, startOff: fork.startOff };
    const { port: met, join, at: where, way: endWay } = done.goal;
    if (met) return shaped({ ...head, end: met.into.from, endWay, endEdges: met.into.edges, endSpan: met.into.span, endOff: met.off });
    return shaped({ ...head, nodes: [...head.nodes, ...join.nodes.slice(where + 1)], end: join.end, endWay: join.endWay, endEdges: join.endEdges, endSpan: join.endSpan, endOff: join.endOff });
  }

  // Each link's way with the board to itself says how calm it can be. The ones that can run straight are put
  // down first, so that no other link takes the line they need; then the fewest bends, then the shortest.
  const alone = new Map(drawn.map((index) => [index, search(index, true)]));
  const calm = (index) => (alone.get(index) ? alone.get(index).turns[alone.get(index).nodes.length] : 9);
  const reach = (index) => alone.get(index)?.length ?? Infinity;
  const order = [...drawn].sort((p, q) => calm(p) - calm(q) || reach(p) - reach(q) || p - q);
  const sound = new Set();
  const lay = (index) => {
    // A link with no clear way on an empty board has none on a full one.
    const clear = alone.get(index) ? search(index, true) : null;
    const route = clear ?? search(index, false);
    if (clear) sound.add(index);
    else sound.delete(index);
    if (!route) return;
    routes.set(index, route);
    count(index, route, 1);
  };
  for (const index of order) lay(index);
  // Then each is taken up and found again, now that the others are down. A straight one stays.
  for (let pass = 0; pass < PASSES; pass++) {
    for (const index of order) {
      const old = routes.get(index);
      if (old && old.turns[old.nodes.length] === 0) continue;
      if (old) count(index, old, -1);
      routes.delete(index);
      lay(index);
    }
  }

  for (const index of drawn) {
    const route = routes.get(index);
    if (!route) {
      found.set(index, { points: elbow(made.parts.get(links[index].from), made.parts.get(links[index].to)), runs: [], sound: false, twin: null });
      continue;
    }
    const corners = [route.start, ...route.nodes.map(at), route.end];
    // Its own stretches: where no other link runs with it.
    const alone = [route.startEdges.every(([edge, id]) => edge.use[id] === 1)];
    for (let k = 0; k + 1 < route.nodes.length; k++) {
      const [edge, id] = between(route.nodes[k], route.nodes[k + 1]);
      alone.push(edge.use[id] === 1);
    }
    alone.push(route.endEdges.every(([edge, id]) => edge.use[id] === 1));
    const runs = [];
    for (let k = 0; k + 1 < corners.length; k++) {
      const [p, q] = [corners[k], corners[k + 1]];
      if (!alone[k] || (p.x === q.x && p.y === q.y)) continue;
      const last = runs[runs.length - 1];
      const straight = last && last.q.x === p.x && last.q.y === p.y && (last.p.x === q.x || last.p.y === q.y) && last.at === k - 1;
      if (straight) [last.q, last.at] = [q, k];
      else runs.push({ p, q, at: k });
    }
    for (const run of runs) run.last = run.at === corners.length - 2;
    found.set(index, { points: tidy(corners), runs, sound: sound.has(index), twin: null });
  }
  for (const [index, line] of lineOf) {
    const whole = found.get(line);
    const [start] = whole.points;
    const back = whole.runs.map((run) => ({ p: run.q, q: run.p, last: run.p.x === start.x && run.p.y === start.y })).reverse();
    whole.twin = index;
    found.set(index, { points: [...whole.points].reverse(), runs: back, sound: whole.sound, twin: line });
  }
  return found;
}

/** A route's corners without the points a straight stretch passes through. */
function tidy(points) {
  const kept = [];
  for (const point of points) {
    const [before, last] = [kept[kept.length - 2], kept[kept.length - 1]];
    if (last && last.x === point.x && last.y === point.y) continue;
    if (before && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) kept.pop();
    kept.push(point);
  }
  return kept;
}

/** A link where the grid gave no way at all: out of one part's side, across, and in at the other's. */
function elbow(a, b) {
  const [ax, ay, bx, by] = [Math.round(a.x + a.width / 2), Math.round(a.y + a.height / 2), Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
  if (b.y >= a.y + a.height || b.y + b.height <= a.y) {
    const [from, to] = by > ay ? [a.y + a.height, b.y] : [a.y, b.y + b.height];
    const middle = Math.round((from + to) / 2);
    return tidy([{ x: ax, y: from }, { x: ax, y: middle }, { x: bx, y: middle }, { x: bx, y: to }]);
  }
  const [from, to] = bx > ax ? [a.x + a.width, b.x] : [a.x, b.x + b.width];
  const middle = Math.round((from + to) / 2);
  return tidy([{ x: from, y: ay }, { x: middle, y: ay }, { x: middle, y: by }, { x: to, y: by }]);
}
