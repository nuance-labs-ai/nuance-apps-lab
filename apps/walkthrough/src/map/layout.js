/**
 * The map's layout: a place for every node, a route for every link and a box
 * for every area.
 *
 * A person reads how control flows off this picture, so it is drawn in ranks
 * along one direction. A node stands in a rank after the nodes that link to
 * it. A link that would have to run the other way (an answer coming back) is
 * marked as a return, and as few are as can be. Within a rank the order is
 * one that crosses few links, each node sits as near as it can to the nodes
 * it links to, and a link that passes over a rank takes a lane of its own
 * there, so no route runs through a node. A link's label has a band of its
 * own in a gap its link crosses, and a place in that band beside the other
 * links that cross it, so no label lies on a node, a link or another label.
 *
 * Nodes that name the same group are an area: they are laid out as a graph
 * of their own and stand together in one box. The boxes, and the nodes in
 * no area, are then laid out the same way one level up. A link that leaves
 * an area takes a lane to the edge of its box, inside it, and lanes round
 * the other boxes outside.
 *
 * Nothing here knows about the page: sizes go in and places come out, as
 * plain numbers, and the same input always gives the same output.
 *
 * One level is made in three steps, in an order the two levels can share:
 * 1. `plan`: what does not depend on any size. Which links run backwards (`returns`), a rank for every
 *    node (`ranked`), every link as a thread through the ranks it passes (`threaded`), and an order
 *    within each rank (`ordered`).
 * 2. `extent`: the room a plan takes at some gaps, which is how the gaps that fit the bounds are found.
 * 3. `place`: every rank's places across the direction (`settle`) and the points of every link (`routed`).
 */

/** The least the gaps may be tightened to, to fit the bounds. */
export const FLOOR = { rank: 24, node: 8 };

/** How far apart two links sit where they meet the same side of a node, at most: room for a line of words between two. */
const PORT = 16;
/** How far a link runs square to a node's edge before it may turn, at most: where an arrowhead goes. */
const LEAD = 8;
/** How far along a gap a link starts to slant after the one beside it that slants the same way, at most. */
const STAGGER = 4;
/** How far a link from a node to itself stands off that node. */
const LOOP = 16;
/** The largest circle of nodes whose every order is weighed for the fewest returns; a larger one gets a close guess. */
const EXACT = 12;
/**
 * How hard a link pulls together what it joins: two nodes, a node and a lane, two lanes of one link. Nodes
 * line up with nodes before they do with a link on its way past, so a long link bends round a row of nodes
 * and not the row round the link; and a long link runs straight between its two bends before anything.
 */
const PULL = [2, 1, 8];
/** How many times the order within the ranks is swept, and how many sweeps in a row may cross no fewer links. */
const SWEEPS = 24;
const STALE = 4;
/**
 * How many times the ranks are pulled against each other to balance them, how many more to line them up,
 * and the movement (px) under which they have settled.
 */
const TURNS = 120;
const LINE_UPS = 60;
const STILL = 0.02;
/** The end of a link that lies outside the graph being laid out: the link runs on to the graph's edge. */
const OUT = -1;

/**
 * @typedef {{width: number, height: number}} Size
 * @typedef {{id: string, width: number, height: number, group?: string}} Box a node, as it is given; `group`
 *   names the area it stands in, if any (a blank name is none)
 * @typedef {{from: string, to: string, label?: Size}} Link a link, as it is given: the ids of its two nodes
 *   and, if its label is to have room, the size of that label
 * @typedef {{x: number, y: number}} Point
 * @typedef {Box & Point & {rank: number, order: number}} Placed a node with its top left corner, its rank along
 *   the direction and its place among the nodes of that rank (both from 0)
 * @typedef {{from: string, to: string, points: Point[], back: boolean, middle: Point & {angle: number}}} Route
 *   a link with its route. `points` run from the edge of `from` to the edge of `to`, the first and the last
 *   stretch square to those edges. `back` says it runs against the direction. `middle` is where its label
 *   goes, centred: a point on the route, in the room kept for a label whose size was given and halfway
 *   along otherwise; `angle` is the way the route heads there (radians, clockwise from pointing right, as
 *   `Math.atan2(dy, dx)` gives it)
 * @typedef {{id: string, label: Point} & Point & Size} Area a group's box: it holds the group's nodes, the
 *   links between them and room for its name, and nothing else stands in it. `label` is the top left corner
 *   of where the name goes: the box's own corner, less its padding, or further along where a link comes in there
 *
 * @typedef {{along: number, across: number}} Room a size as the layout sees it: along the direction, and across it
 * @typedef {{from: number, to: number, label: Room|null, back?: boolean}} Arc a link between two places in a
 *   list of nodes. Either end may be `OUT`; such a link is told which way it runs (`back`)
 *
 * @typedef {object} Item one thing that takes room in a rank: a node, or a lane for a link on its way past
 * @property {number} node the node's place in the list given, or -1 for a lane
 * @property {number} rank
 * @property {number} hint where it falls in the order given: its node's place, or for a lane the place of the node it leads to
 * @property {number} size its room across the direction
 * @property {number} room more room kept after it, for its links to itself
 * @property {number} at its centre across the direction
 * @property {number} order its place in its rank
 * @property {Tie[]} up what it is linked to in the rank before
 * @property {Tie[]} down what it is linked to in the rank after
 *
 * @typedef {{to: Item, pull: number, say: number, shift: number}} Tie one end of a link between two items in
 *   neighbouring ranks: what it leads to, how hard it pulls, how much say it has in where the item lines up
 *   (see `lined`), and how far from in line with `to` the item stands when the link between them runs straight
 *
 * @typedef {object} Thread a link as it passes through the ranks, from the earlier rank to the later one
 *   whichever way the link itself runs
 * @property {Item[]} items the node it starts from, a lane in each rank it passes over, the node it ends at
 * @property {[Tie, Tie][]} ties the two ends of the tie between each item and the next
 * @property {boolean} start whether it starts at a node; if not it comes in from the edge before the first rank
 * @property {boolean} end whether it ends at a node; if not it runs out to the edge after the last rank
 * @property {{first: number|null, last: number|null}} fixed where it meets the node at either end, from that
 *   node's middle, when that is settled already
 */

/** Whether a size is one to place: a width and a height that are numbers, neither less than nothing. */
const sized = (size) => [size?.width, size?.height].every((side) => Number.isFinite(side) && side >= 0);

/**
 * The links as pairs of places in the list of nodes. A layout of something that is not a graph is refused,
 * and so is a node or a label with no size: a place worked out from one would be no number at all.
 */
function read(nodes, links) {
  const place = new Map();
  nodes.forEach((node, i) => {
    if (place.has(node.id)) throw new Error(`layout: two nodes are called "${node.id}"`);
    if (!sized(node)) throw new Error(`layout: the node "${node.id}" has no size: its width and height are numbers`);
    place.set(node.id, i);
  });
  return links.map((link) => {
    const from = place.get(link.from);
    const to = place.get(link.to);
    if (from === undefined || to === undefined) throw new Error(`layout: the link from "${link.from}" to "${link.to}" names a node that was not given`);
    if (link.label && !sized(link.label)) throw new Error(`layout: the label of the link from "${link.from}" to "${link.to}" has no size: its width and height are numbers`);
    return { from, to };
  });
}

/** Whether a link joins two different nodes of the graph being laid out. */
const joins = (arc) => arc.from !== arc.to && arc.from !== OUT && arc.to !== OUT;

// ───────────── returns ─────────────

/** The circles: every set of two or more nodes that can each reach all the others, as places in the order given. */
function circles(count, arcs) {
  const out = Array.from({ length: count }, () => []);
  for (const arc of arcs) if (joins(arc)) out[arc.from].push(arc.to);
  const found = [];
  const met = new Array(count).fill(-1);
  const low = new Array(count).fill(0);
  const open = [];
  const waiting = new Array(count).fill(false);
  let clock = 0;
  const visit = (node) => {
    met[node] = low[node] = clock++;
    open.push(node);
    waiting[node] = true;
    for (const next of out[node]) {
      if (met[next] < 0) {
        visit(next);
        low[node] = Math.min(low[node], low[next]);
      } else if (waiting[next]) low[node] = Math.min(low[node], met[next]);
    }
    if (low[node] !== met[node]) return;
    const circle = [];
    let last;
    do {
      last = open.pop();
      waiting[last] = false;
      circle.push(last);
    } while (last !== node);
    if (circle.length > 1) found.push(circle.sort((a, b) => a - b));
  };
  for (let node = 0; node < count; node++) if (met[node] < 0) visit(node);
  return found;
}

/** How many links run from each node of a circle to each other one. */
function tally(circle, arcs) {
  const within = new Map(circle.map((node, i) => [node, i]));
  const counts = circle.map(() => new Array(circle.length).fill(0));
  for (const arc of arcs) {
    const from = within.get(arc.from);
    const to = within.get(arc.to);
    if (from !== undefined && to !== undefined && from !== to) counts[from][to] += 1;
  }
  return counts;
}

/**
 * The order of a circle's nodes that leaves the fewest links running backwards and, among such orders, takes
 * the fewest pairs of nodes out of the order they were given in. Every order is weighed, one set of nodes at
 * a time: the best order of a set ends with one of its nodes, after the best order of the rest.
 */
function fewest(counts) {
  const size = counts.length;
  const sets = 1 << size;
  const worse = size * size;
  const ones = new Uint8Array(sets);
  for (let set = 1; set < sets; set++) ones[set] = ones[set >> 1] + (set & 1);
  // toward[node][set]: how many links run from the node to the nodes of the set.
  const toward = counts.map((row) => {
    const sums = new Uint16Array(sets);
    for (let set = 1; set < sets; set++) sums[set] = sums[set & (set - 1)] + row[31 - Math.clz32(set & -set)];
    return sums;
  });
  const cost = new Float64Array(sets);
  const last = new Uint8Array(sets);
  for (let set = 1; set < sets; set++) {
    let least = Infinity;
    for (let node = 0; node < size; node++) {
      if (!(set & (1 << node))) continue;
      const rest = set ^ (1 << node);
      // Last of the set, the node's links to the rest run backwards, and it stands after every later-given node there.
      const here = cost[rest] + toward[node][rest] * worse + ones[rest >> (node + 1)];
      if (here < least) {
        least = here;
        last[set] = node;
      }
    }
    cost[set] = least;
  }
  const order = [];
  for (let set = sets - 1; set; set ^= 1 << last[set]) order.unshift(last[set]);
  return order;
}

/**
 * An order for a circle too large to weigh every order of: the nodes as a walk from the first one comes to
 * the end of them, each before all it led the walk to. Only a link back to a node the walk was still on
 * its way from runs backwards. The order given is kept instead when it turns no more links back.
 */
function walked(counts) {
  const order = [];
  const seen = new Set();
  const visit = (node) => {
    seen.add(node);
    counts[node].forEach((links, next) => links > 0 && !seen.has(next) && visit(next));
    order.unshift(node);
  };
  counts.forEach((_, node) => seen.has(node) || visit(node));
  const backwards = (nodes) => nodes.reduce((sum, node, i) => sum + nodes.slice(0, i).reduce((some, earlier) => some + counts[node][earlier], 0), 0);
  const given = counts.map((_, node) => node);
  return backwards(order) < backwards(given) ? order : given;
}

/**
 * Which links run backwards. Only a link inside a circle can, and each circle is put in the order that turns
 * the fewest back; for a tie, the order nearest the one the nodes were given in. A link that leaves the
 * graph runs the way it says it does.
 *
 * @returns {boolean[]} for each link, whether it is a return
 */
function returns(count, arcs) {
  const back = arcs.map((arc) => (arc.from === OUT || arc.to === OUT) && Boolean(arc.back));
  for (const circle of circles(count, arcs)) {
    const counts = tally(circle, arcs);
    const order = circle.length <= EXACT ? fewest(counts) : walked(counts);
    const place = new Map(order.map((within, i) => [circle[within], i]));
    arcs.forEach((arc, k) => {
      if (place.has(arc.from) && place.has(arc.to) && place.get(arc.from) > place.get(arc.to)) back[k] = true;
    });
  }
  return back;
}

// ───────────── ranks ─────────────

/**
 * A rank for every node. A node that links to another, or out of the graph, gets the first rank if nothing
 * leads to it, and otherwise the rank after the last node that leads to it, a return counting the other way
 * round. A node with more links going out than coming in then moves on to stand just before what it feeds,
 * so its links are short; what a link out of the graph feeds lies after the last rank. The nodes that link
 * to nothing stand in ranks of their own after the rest, in the order given, `fit` to a rank at most.
 *
 * @returns {number[]} each node's rank
 */
function ranked(count, arcs, back, fit) {
  // One place more than the nodes, for whatever lies outside after the last rank.
  const out = Array.from({ length: count + 1 }, () => []);
  const into = Array.from({ length: count + 1 }, () => []);
  const comes = new Array(count + 1).fill(0);
  const linked = new Array(count + 1).fill(false);
  arcs.forEach((arc, k) => {
    if (arc.from === arc.to) return;
    const [first, last] = back[k] ? [arc.to, arc.from] : [arc.from, arc.to];
    const end = last === OUT ? count : last;
    linked[end] = true;
    comes[end] += 1;
    if (first === OUT) return;
    linked[first] = true;
    out[first].push(end);
    into[end].push(first);
  });
  // The nodes in a line that has each after all that lead to it.
  const waits = into.map((before) => before.length);
  const line = [];
  for (let node = 0; node <= count; node++) if (linked[node] && waits[node] === 0) line.push(node);
  for (let i = 0; i < line.length; i++) for (const next of out[line[i]]) if (--waits[next] === 0) line.push(next);
  const rank = new Array(count + 1).fill(-1);
  for (const node of line) rank[node] = Math.max(0, ...into[node].map((before) => rank[before] + 1));
  rank[count] = 1 + Math.max(-1, ...rank.slice(0, count));
  for (let i = line.length - 1; i >= 0; i--) {
    const node = line[i];
    if (node < count && out[node].length > comes[node]) rank[node] = Math.min(...out[node].map((after) => rank[after])) - 1;
  }
  // Moving on may have emptied a rank: the ranks in use are numbered again from 0.
  const own = rank.slice(0, count);
  const used = [...new Set(own.filter((r) => r >= 0))].sort((a, b) => a - b);
  const fullest = Math.max(0, ...used.map((r) => own.filter((one) => one === r).length));
  const loose = own.filter((r) => r < 0).length;
  const each = Math.max(1, Math.min(fit, Math.max(fullest, Math.ceil(Math.sqrt(loose)))));
  let next = 0;
  return own.map((r) => (r >= 0 ? used.indexOf(r) : used.length + Math.floor(next++ / each)));
}

// ───────────── threads ─────────────

/**
 * Every node as an item in its rank, and every link between two nodes as a thread: the item it starts from,
 * a lane in each rank it passes over, and the item it ends at. A link that leaves the graph has lanes as
 * far as the edge on that side.
 *
 * @returns {{own: Item[], items: Item[], threads: (Thread|null)[]}} `own` by node, `threads` by link
 *   (`null` for a link from a node to itself)
 */
function threaded(sizes, rooms, arcs, back, rank, ranks) {
  const item = (node, at, hint, size, room) => ({ node, rank: at, hint, size, room, at: 0, order: 0, up: [], down: [] });
  const own = sizes.map((size, node) => item(node, rank[node], node, size.across, rooms[node]));
  const items = [...own];
  const threads = arcs.map((arc, k) => {
    if (arc.from === arc.to) return null;
    const [first, last] = (back[k] ? [arc.to, arc.from] : [arc.from, arc.to]).map((node) => (node === OUT ? null : own[node]));
    const lanes = [];
    for (let at = first ? first.rank + 1 : 0; at < (last ? last.rank : ranks); at++) lanes.push(item(-1, at, (last ?? first).node, 0, 0));
    items.push(...lanes);
    const all = [first, ...lanes, last].filter(Boolean);
    const ties = all.slice(1).map((next, i) => {
      const pull = PULL[(all[i].node < 0 ? 1 : 0) + (next.node < 0 ? 1 : 0)];
      const pair = [{ to: next, pull, say: 0, shift: 0 }, { to: all[i], pull, say: 0, shift: 0 }];
      all[i].down.push(pair[0]);
      next.up.push(pair[1]);
      return pair;
    });
    return { items: all, ties, start: Boolean(first), end: Boolean(last), fixed: { first: null, last: null } };
  });
  return { own, items, threads };
}

/**
 * Settles where a thread meets the node at one of its ends, as a distance across from that node's middle,
 * and has the items beside that end stand where the link between them then runs straight.
 */
function pinned(thread, end, offset) {
  thread.fixed[end] = offset;
  const [first, last] = [thread.fixed.first ?? 0, thread.fixed.last ?? 0];
  const set = (pair, shift) => {
    pair[0].shift = shift;
    pair[1].shift = -shift;
  };
  if (thread.ties.length === 1) set(thread.ties[0], last - first);
  else {
    set(thread.ties[0], -first);
    set(thread.ties[thread.ties.length - 1], last);
  }
}

// ───────────── the order within a rank ─────────────

/** For each node, the first-given node it is joined to by any chain of links: nodes with the same one hang together. */
function islands(count, arcs) {
  const head = Array.from({ length: count }, (_, node) => node);
  const find = (node) => (head[node] === node ? node : (head[node] = find(head[node])));
  for (const arc of arcs) {
    if (!joins(arc)) continue;
    const a = find(arc.from);
    const b = find(arc.to);
    if (a !== b) head[Math.max(a, b)] = Math.min(a, b);
  }
  return head.map((_, node) => find(node));
}

/**
 * A first order for every rank: each node followed down its links before the next node is begun, an island
 * at a time, in the order the nodes were given. What is linked starts out side by side, and what was given
 * first comes first.
 *
 * @returns {Item[][]} the items of each rank, in order
 */
function seeded(items, ranks, island) {
  const rows = Array.from({ length: ranks }, () => []);
  const seen = new Set();
  const visit = (item) => {
    if (seen.has(item)) return;
    seen.add(item);
    item.order = rows[item.rank].push(item) - 1;
    for (const tie of [...item.down].sort((a, b) => a.to.hint - b.to.hint)) visit(tie.to);
  };
  items
    .filter((item) => item.node >= 0)
    .sort((a, b) => island[a.node] - island[b.node] || a.rank - b.rank || a.node - b.node)
    .forEach(visit);
  // What no node leads down to: the lanes of links that come in from the edge.
  items.forEach(visit);
  return rows;
}

/** How many pairs of links cross between a rank and the next one, which holds `width` items. */
function crossings(row, width) {
  const ends = [];
  for (const item of row) ends.push(...item.down.map((tie) => tie.to.order).sort((a, b) => a - b));
  // Two links cross when the later one ends before the earlier: counted with a tree of how many ended where.
  const tree = new Uint16Array(width + 1);
  let crossed = 0;
  ends.forEach((end, earlier) => {
    let notAfter = 0;
    for (let i = end + 1; i > 0; i -= i & -i) notAfter += tree[i];
    crossed += earlier - notAfter;
    for (let i = end + 1; i <= width; i += i & -i) tree[i] += 1;
  });
  return crossed;
}

/** How many links of `first` cross links of `second` when `first` stands before it in their rank. */
function tangled(first, second) {
  let crossed = 0;
  for (const side of ["up", "down"]) {
    for (const a of first[side]) for (const b of second[side]) if (a.to.order > b.to.order) crossed += 1;
  }
  return crossed;
}

/** Swaps neighbours in a rank wherever that uncrosses more links than it crosses, until no swap helps. */
function untangle(rows) {
  for (let pass = 0, helped = true; helped && pass < 8; pass++) {
    helped = false;
    for (const row of rows) {
      for (let i = 0; i + 1 < row.length; i++) {
        const [first, second] = [row[i], row[i + 1]];
        if (tangled(first, second) <= tangled(second, first)) continue;
        [row[i], row[i + 1]] = [second, first];
        [second.order, first.order] = [i, i + 1];
        helped = true;
      }
    }
  }
}

/**
 * Puts one rank in the order of where its items' links lead in the rank beside it (`side`): each item at the
 * average place of what it is linked to there. An item linked to nothing there keeps its place, and two that
 * tie keep their order, or with `late` swap it, which lets a later sweep out of a rut.
 */
function sweep(row, side, late) {
  const wish = row.map((item) => (item[side].length ? item[side].reduce((sum, tie) => sum + tie.to.order, 0) / item[side].length : null));
  const moving = row.map((_, i) => i).filter((i) => wish[i] !== null);
  moving.sort((a, b) => wish[a] - wish[b] || (late ? b - a : a - b));
  let next = 0;
  const sorted = row.map((item, i) => (wish[i] === null ? item : row[moving[next++]]));
  sorted.forEach((item, i) => {
    row[i] = item;
    item.order = i;
  });
}

/**
 * The order within each rank: the first order, then sweeps down and up the ranks that sort each by its
 * neighbours and untangle it, keeping the order that crossed the fewest links. The first to reach that
 * count is kept, so the order the nodes were given in decides between orders that cross as few.
 */
function ordered(items, ranks, island) {
  const rows = seeded(items, ranks, island);
  const count = () => rows.slice(0, -1).reduce((sum, row, at) => sum + crossings(row, rows[at + 1].length), 0);
  untangle(rows);
  let best = rows.map((row) => [...row]);
  let least = count();
  for (let turn = 0, stale = 0; least > 0 && turn < SWEEPS && stale < STALE; turn++) {
    const late = turn % 4 >= 2;
    if (turn % 2 === 0) for (let at = 1; at < ranks; at++) sweep(rows[at], "up", late);
    else for (let at = ranks - 2; at >= 0; at--) sweep(rows[at], "down", late);
    untangle(rows);
    const now = count();
    if (now < least) {
      [best, least, stale] = [rows.map((row) => [...row]), now, 0];
    } else stale += 1;
  }
  best.forEach((row) => row.forEach((item, i) => (item.order = i)));
  return best;
}

// ───────────── places across the direction ─────────────

/** The room between two items that stand next to each other in a rank: `spacing.node` between two nodes, `spacing.lane` beside a lane. */
const apart = (a, b, spacing) => (a.node >= 0 && b.node >= 0 ? spacing.node : spacing.lane);

/** The room a passing link keeps on either side: half a node's gap, so one link between two nodes moves neither. */
const spaced = (node) => ({ node, lane: Math.max(1, Math.round(node / 2)) });

/** How far each item's centre is from the first one's when the rank is packed as close as its gaps allow. */
function offsets(row, spacing) {
  let run = 0;
  return row.map((item, i) => {
    if (i > 0) run += row[i - 1].size / 2 + row[i - 1].room + apart(row[i - 1], item, spacing) + item.size / 2;
    return run;
  });
}

/** The room the fullest rank takes across the direction, packed as close as the gaps allow. */
function breadth(rows, spacing) {
  return rows.reduce((most, row) => {
    const last = row[row.length - 1];
    return Math.max(most, row[0].size / 2 + offsets(row, spacing)[row.length - 1] + last.size / 2 + last.room);
  }, 0);
}

/** From where to where the ranks reach across the direction. */
function span(rows) {
  let start = Infinity;
  let end = -Infinity;
  for (const row of rows) {
    const last = row[row.length - 1];
    start = Math.min(start, row[0].at - row[0].size / 2);
    end = Math.max(end, last.at + last.size / 2 + last.room);
  }
  return [start, end];
}

/** The place that makes the squares of some pulls least: the weighted mean of where they pull to. */
function mean(wishes) {
  let [sum, weight] = [0, 0];
  for (const [place, pull] of wishes) [sum, weight] = [sum + place * pull, weight + pull];
  return sum / weight;
}

/**
 * The stretch of places that make the pulls themselves least: from the weighted median of where they pull
 * to, as far as the next wish when the two halves weigh the same.
 */
function stretch(wishes) {
  const sorted = [...wishes].sort((a, b) => a[0] - b[0]);
  const half = sorted.reduce((sum, wish) => sum + wish[1], 0) / 2;
  let i = 0;
  let before = 0;
  while (before + sorted[i][1] < half) before += sorted[i++][1];
  const tied = before + sorted[i][1] === half && i + 1 < sorted.length;
  return [sorted[i][0], sorted[tied ? i + 1 : i][0]];
}

/**
 * Says how much say each tie has in where its item lines up; the ties with the most say settle it.
 * - 3: between two nodes that each have another node to line up with. These make the rows: such a node
 *   stands in line with its like, and midway between two.
 * - 2: between a node and its only neighbour, a leaf. The leaf follows the node; the node heeds its
 *   leaves only when it has no neighbour but leaves, and then stands midway over them.
 * - 1: any tie of an item with no node beside it, a lane among them: it lines up by all its ties.
 * - 0: a second tie to the same place on the same node, a node's tie to a lane, or to a leaf when it has more than leaves.
 *
 * Say goes both ways or neither between items that could push each other along: a tie heeded from one end
 * only, between two that both move, would walk the pair across the page a little at every pull.
 */
function lined(rows) {
  const beside = (item) => new Set([...item.up, ...item.down].filter((tie) => tie.pull === PULL[0]).map((tie) => tie.to));
  const friends = new Map(rows.flat().map((item) => [item, beside(item)]));
  const leaf = (item) => friends.get(item).size === 1;
  for (const [item, mine] of friends) {
    const firm = !leaf(item) && [...mine].some((other) => !leaf(other));
    const said = new Map();
    for (const tie of [...item.up, ...item.down]) {
      const shifts = said.get(tie.to) ?? said.set(tie.to, new Set()).get(tie.to);
      if (mine.size === 0) tie.say = 1;
      else if (!mine.has(tie.to) || shifts.has(tie.shift)) tie.say = 0;
      else if (!firm) tie.say = 2;
      else tie.say = leaf(tie.to) ? 0 : 3;
      shifts.add(tie.shift);
    }
  }
}

/**
 * The place that stands items in line: the middle of the stretch that suits best the ties with the most
 * say among theirs. Unlike the mean it is the very place of something they are linked to, or halfway
 * between two such: a node comes to stand exactly beside the node before it, or exactly between two it
 * leads to, and a link on its way past gives way to the node, not the node to the link.
 */
function median(wishes) {
  const most = wishes.reduce((say, wish) => Math.max(say, wish[2]), -Infinity);
  const [low, high] = stretch(wishes.filter((wish) => wish[2] === most));
  return (low + high) / 2;
}

/**
 * Moves one rank's items to where their links pull them. Each item wishes to stand where what it is linked
 * to stands, in the ranks on either side; `centre` (`mean` or `median`) turns wishes into one place; and
 * the rank takes the places nearest its wishes that keep its order, the room between its items, and `lo`
 * and `hi`. Neighbours whose wishes would have them pass each other move as one block, to the centre of
 * all the block's wishes. An item linked to nothing wishes, faintly, to stay where it is.
 *
 * @returns {number} how far the item that moved most moved
 */
function pull(row, spacing, lo, hi, centre) {
  const offset = offsets(row, spacing);
  const blocks = [];
  row.forEach((item, i) => {
    // A wish is kept as where the block's first item would stand, so that a block's wishes can be pooled.
    const ties = [...item.up, ...item.down];
    const wishes = ties.length ? ties.map((tie) => [tie.to.at + tie.shift - offset[i], tie.pull, tie.say]) : [[item.at - offset[i], 1e-6, -1]];
    let block = { wishes, size: 1 };
    block.at = centre(block.wishes);
    while (blocks.length > 0 && blocks[blocks.length - 1].at > block.at) {
      const before = blocks.pop();
      block = { wishes: before.wishes.concat(block.wishes), size: before.size + block.size };
      block.at = centre(block.wishes);
    }
    blocks.push(block);
  });
  const last = row[row.length - 1];
  const least = lo + row[0].size / 2;
  const most = hi - last.size / 2 - last.room - offset[row.length - 1];
  let moved = 0;
  let i = 0;
  for (const block of blocks) {
    const base = Math.min(Math.max(block.at, least), most);
    for (const end = i + block.size; i < end; i++) {
      moved = Math.max(moved, Math.abs(base + offset[i] - row[i].at));
      row[i].at = base + offset[i];
    }
  }
  return moved;
}

/** Sets a rank's items on whole pixels, still in order, still apart, and still between `lo` and `hi`. */
function snap(row, spacing, lo, hi) {
  let least = Math.ceil(lo);
  row.forEach((item, i) => {
    const start = Math.max(Math.round(item.at - item.size / 2), least);
    item.at = start + item.size / 2;
    if (i + 1 < row.length) least = start + item.size + item.room + apart(item, row[i + 1], spacing);
  });
  let most = Math.floor(hi);
  for (let i = row.length - 1; i >= 0; i--) {
    const item = row[i];
    item.at -= Math.max(0, item.at + item.size / 2 + item.room - most);
    if (i > 0) most = item.at - item.size / 2 - apart(row[i - 1], item, spacing);
  }
}

/**
 * Stands an item exactly in line with something it is linked to in the rank before when it is within half
 * a pixel of that, so that setting them on whole pixels cannot part the two by one.
 */
function weld(rows) {
  for (const row of rows) {
    for (const item of row) {
      const near = item.up.find((tie) => Math.abs(tie.to.at + tie.shift - item.at) < 0.5);
      if (near) item.at = near.to.at + near.shift;
    }
  }
}

/**
 * Lets a lane past the node beside it when its link would be shorter on the far side and no more links
 * would cross for it. The order within a rank is settled by crossings alone, and where two orders cross
 * as few, only the places say which sends a link the long way round a node. A lane that would gain less
 * than a pixel stays, so that nothing turns on the last digits of a place.
 *
 * @returns {boolean} whether any lane moved
 */
function relieve(rows) {
  const wish = (lane) => mean([...lane.up, ...lane.down].map((tie) => [tie.to.at + tie.shift, tie.pull]));
  const swap = (row, i) => {
    [row[i], row[i + 1]] = [row[i + 1], row[i]];
    [row[i].order, row[i + 1].order] = [i, i + 1];
  };
  let moved = false;
  for (const row of rows) {
    for (let pass = 0, helped = true; helped && pass < row.length; pass++) {
      helped = false;
      for (let i = 0; i + 1 < row.length; i++) {
        const [first, second] = [row[i], row[i + 1]];
        const back = first.node >= 0 && second.node < 0 && wish(second) < first.at - 1;
        const on = first.node < 0 && second.node >= 0 && wish(first) > second.at + 1;
        if (!(back || on) || tangled(second, first) > tangled(first, second)) continue;
        swap(row, i);
        helped = moved = true;
      }
    }
  }
  return moved;
}

/**
 * Every item's place across the direction, from 0. The ranks start packed about one line, the ranks of
 * nodes linked to nothing as a block about it. Each in turn is
 * then pulled toward its neighbours by the mean until none moves: every such pull lessens the same sum
 * over all the links, so the ranks come to one balanced arrangement whichever they started in. From there
 * they are pulled by the median, which stands nodes exactly in line where the mean left them nearly so,
 * and once more if a lane found a shorter way. If the arrangement is broader than `limit`, the ranks are
 * pulled again between two walls `limit` apart. Last, every place is set on a whole pixel.
 */
function settle(rows, spacing, limit) {
  let level = null;
  for (const row of rows) {
    const offset = offsets(row, spacing);
    const last = row.length - 1;
    let middle = (offset[last] + row[last].size / 2 + row[last].room - row[0].size / 2) / 2;
    // Ranks of nodes linked to nothing have only where they start to say where they stand: they start level.
    if (row.every((item) => item.up.length + item.down.length === 0)) middle = level ??= middle;
    row.forEach((item, i) => (item.at = offset[i] - middle));
  }
  const pulled = (centre, turns, lo, hi) => {
    for (let turn = 0, moved = Infinity; turn < turns && moved >= STILL; turn++) {
      moved = 0;
      for (let i = 0; i < rows.length; i++) moved = Math.max(moved, pull(rows[turn % 2 ? rows.length - 1 - i : i], spacing, lo, hi, centre));
    }
  };
  lined(rows);
  let [lo, hi] = [-Infinity, Infinity];
  pulled(mean, TURNS, lo, hi);
  pulled(median, LINE_UPS, lo, hi);
  if (relieve(rows)) pulled(median, LINE_UPS, lo, hi);
  const [start, end] = span(rows);
  if (end - start > limit) {
    lo = Math.floor((start + end - limit) / 2);
    hi = lo + limit;
    pulled(mean, TURNS, lo, hi);
    pulled(median, LINE_UPS, lo, hi);
  }
  weld(rows);
  for (const row of rows) snap(row, spacing, lo, hi);
  const [first] = span(rows);
  for (const row of rows) for (const item of row) item.at -= first;
}

// ───────────── routes ─────────────

/**
 * Where each thread meets the node at either end. The links on one side of a node are spread along it in
 * the order of where they lead next, so they leave without crossing. A link to something that stands
 * level with the node leaves from the middle of the side and so runs straight, and the others are spread
 * from there; with nothing level, the links are spread about the middle. Links between the same two
 * nodes run side by side, as far apart at one end as at the other. An end that is settled already stays.
 *
 * @returns {{first: number, last: number}[]} by link: the place across the direction at the thread's first and last item
 */
function ports(threads) {
  const sides = { first: new Map(), last: new Map() };
  const meets = threads.map(() => ({ first: 0, last: 0 }));
  threads.forEach((thread, k) => {
    if (!thread) return;
    const { items, fixed } = thread;
    const count = items.length;
    for (const [end, far, there, item, toward] of [["first", "last", thread.start, items[0], items[1]], ["last", "first", thread.end, items[count - 1], items[count - 2]]]) {
      if (!there) continue;
      if (fixed[end] !== null) {
        meets[k][end] = item.at + fixed[end];
        continue;
      }
      // Where it leads next: the item beside this one, or straight out to the edge.
      const leads = toward ? toward.at + (count === 2 ? fixed[far] ?? 0 : 0) : item.at;
      if (!sides[end].has(item)) sides[end].set(item, { item, links: [] });
      sides[end].get(item).links.push({ k, toward, leads });
    }
  });
  for (const end of ["first", "last"]) {
    for (const side of sides[end].values()) {
      const { item, links } = side;
      links.sort((a, b) => a.leads - b.leads || a.k - b.k);
      const level = links.filter((link) => link.leads === item.at).length;
      // The place in the row of links that stands at the middle of the side: the middle of the level ones, or of them all.
      side.centre = level > 0 ? links.findIndex((link) => link.leads === item.at) + (level - 1) / 2 : (links.length - 1) / 2;
      const pitch = Math.min(PORT, item.size / 2 / (Math.max(side.centre, links.length - 1 - side.centre) + 1));
      side.step = pitch >= 1 ? Math.floor(pitch) : pitch;
    }
  }
  for (const [end, other] of [["first", "last"], ["last", "first"]]) {
    for (const { item, links, centre, step } of sides[end].values()) {
      links.forEach((link, i) => {
        // Level links are as far apart as the tighter of their two ends allows, so that they run straight.
        const facing = link.leads === item.at && link.toward && sides[other].get(link.toward);
        const place = item.at + (i - centre) * (facing ? Math.min(step, facing.step) : step);
        meets[link.k][end] = step >= 1 ? Math.round(place) : place;
      });
    }
  }
  return meets;
}

/**
 * Sets the slants of one stretch of a gap. The links that slant the same way start their slants one after
 * another, the one furthest that way first. Each then stays as far from the next as it started, however
 * shallow the slant: side by side on one line they would close up to nothing where they run far across.
 * And since the one ahead always leaves first, two that keep their order across the stretch never cross in it.
 */
function staggered(zone) {
  for (const way of [1, -1]) {
    const slanting = zone.slants.filter((slant) => (slant.to - slant.from) * way > 0).sort((a, b) => (b.from - a.from) * way);
    const each = Math.min(STAGGER, zone.free / (2 * slanting.length));
    const step = each >= 1 ? Math.floor(each) : each;
    slanting.forEach((slant, i) => Object.assign(slant, { wait: i * step, span: zone.free - (slanting.length - 1) * step }));
  }
}

/**
 * Gives every link that crosses a gap its place in the band kept there for labels: side by side in the
 * order they cross, each as near halfway between its two ends as the others leave it, a label taking the
 * room it asked for. Where they are in each other's way, a link that runs straight stays straight and one
 * that slants gives way. The band reaches from `lo` to `hi`.
 */
function banded(crossing, spacing, lo, hi) {
  const row = crossing
    .map((hop) => ({ hop, node: -1, size: hop.size, room: 0, at: 0, down: [], up: [{ to: { at: (hop.from + hop.to) / 2 }, shift: 0, pull: 1, say: hop.from === hop.to ? 1 : 0 }] }))
    .sort((a, b) => a.up[0].to.at - b.up[0].to.at || a.hop.from - b.hop.from || a.hop.k - b.hop.k);
  pull(row, spacing, lo, hi, median);
  snap(row, spacing, lo, hi);
  for (const item of row) item.hop.via = item.at;
}

/**
 * Every thread's points, as [along, across] pairs from its first item to its last, and for a link with a
 * label the middle of the room kept for it. A thread leaves a node square to its edge and arrives square
 * to the other's; it crosses a rank it passes over in a straight lane, and a band of labels straight too;
 * it slants only in the gaps between, where nothing stands. One that leaves the graph runs straight to
 * the edge (0, or `length`). The bands of labels reach from `lo` to `hi`.
 *
 * @returns {{paths: (number[][]|null)[], middles: (number[]|null)[]}} by link
 */
function routed(plan, strips, corners, gap, spacing, length, lo, hi) {
  const { threads, arcs, sizes, bands } = plan;
  const meets = ports(threads);
  const lead = leadAt(gap);
  // Every crossing of a gap: the thread, the gap it crosses (after which rank), and its place across before and after.
  const hops = [];
  threads.forEach((thread, k) => {
    if (!thread) return;
    const { items } = thread;
    for (let i = 0; i + 1 < items.length; i++) {
      hops.push({
        k,
        after: items[i].rank,
        from: i === 0 && thread.start ? meets[k].first : items[i].at,
        to: i + 2 === items.length && thread.end ? meets[k].last : items[i + 1].at,
        size: plan.spot[k] === items[i].rank ? arcs[k].label.across : 0,
        via: 0,
        slants: [],
      });
    }
  });
  const middles = threads.map(() => null);
  const slant = (hop, zone, from, to) => {
    const one = { zone, from, to, wait: 0, span: zone.free };
    hop.slants.push(one);
    zone.slants.push(one);
  };
  for (let after = 0; after + 1 < strips.length; after++) {
    const edge = strips[after].start + strips[after].size;
    const crossing = hops.filter((hop) => hop.after === after);
    const wide = gapAfter(plan, after, gap);
    const half = Math.floor(wide / 2);
    if (bands[after] === 0) {
      const zone = { start: edge + lead, free: wide - 2 * lead, slants: [] };
      for (const hop of crossing) slant(hop, zone, hop.from, hop.to);
      staggered(zone);
      continue;
    }
    // A band of labels halves the gap: the links slant to their places in it, cross it straight, and slant on.
    banded(crossing, spacing, lo, hi);
    const zones = [{ start: edge + lead, free: half - lead, slants: [] }, { start: edge + half + bands[after], free: wide - half - lead, slants: [] }];
    for (const hop of crossing) {
      slant(hop, zones[0], hop.from, hop.via);
      slant(hop, zones[1], hop.via, hop.to);
      if (plan.spot[hop.k] === after) middles[hop.k] = [edge + half + bands[after] / 2, hop.via];
    }
    zones.forEach(staggered);
  }
  const edges = (item) => [corners[item.node][0], corners[item.node][0] + sizes[item.node].along];
  const paths = threads.map((thread, k) => {
    if (!thread) return null;
    const first = thread.items[0];
    return [thread.start ? [edges(first)[1], meets[k].first] : [0, first.node < 0 ? first.at : meets[k].last]];
  });
  for (const hop of hops) {
    for (const one of hop.slants) paths[hop.k].push([one.zone.start + one.wait, one.from], [one.zone.start + one.wait + one.span, one.to]);
  }
  threads.forEach((thread, k) => {
    if (!thread) return;
    const last = thread.items[thread.items.length - 1];
    paths[k].push(thread.end ? [edges(last)[0], meets[k].last] : [length, last.node < 0 ? last.at : meets[k].first]);
  });
  return { paths, middles };
}

/** A route without the points that say nothing: one that repeats the point before it, or lies straight between its neighbours. */
function tidy(points) {
  const kept = [];
  for (const point of points) {
    const [before, last] = [kept[kept.length - 2], kept[kept.length - 1]];
    if (last && last.x === point.x && last.y === point.y) continue;
    if (before && (last.x - before.x) * (point.y - last.y) === (last.y - before.y) * (point.x - last.x)) kept.pop();
    kept.push(point);
  }
  return kept;
}

/** The point halfway along a route, and the way the route is heading there. */
function halfway(points) {
  const lengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
  let left = lengths.reduce((sum, one) => sum + one, 0) / 2;
  let i = 0;
  while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
  const [from, to] = [points[i], points[i + 1]];
  const part = lengths[i] > 0 ? left / lengths[i] : 0;
  return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, angle: Math.atan2(to.y - from.y, to.x - from.x) };
}

// ───────────── one level ─────────────

/**
 * What a graph's layout is whatever the sizes and the gaps: which links run back, every node's rank, the
 * threads, the order within each rank, and the gap each label has its band in.
 *
 * @param {Room[]} sizes the nodes' sizes; a size may be set later (`resize`), before the plan is measured or placed
 * @param {Arc[]} arcs
 * @param {number} [fit] how many nodes that link to nothing may share a rank
 */
function plan(sizes, arcs, fit = Infinity) {
  const back = returns(sizes.length, arcs);
  const rank = ranked(sizes.length, arcs, back, fit);
  const ranks = 1 + Math.max(-1, ...rank);
  const loops = sizes.map(() => []);
  arcs.forEach((arc, k) => arc.from === arc.to && loops[arc.from].push(k));
  const rooms = loops.map((mine) => mine.reduce((sum, k) => sum + LOOP + (arcs[k].label ? arcs[k].label.across : 0), 0));
  const { own, items, threads } = threaded(sizes, rooms, arcs, back, rank, ranks);
  const rows = ordered(items, ranks, islands(sizes.length, arcs));
  // A label stands in one of the gaps its link crosses: the one with the least room taken by labels so far,
  // the links with the fewest gaps to choose from choosing first, and of two gaps as empty the one nearer
  // the link's middle. A gap's band is as long as its longest label, and as broad as the links that cross
  // the gap side by side, with their labels.
  const spot = arcs.map(() => -1);
  const bands = new Array(Math.max(0, ranks - 1)).fill(0);
  const crowd = bands.map(() => ({ size: 0, count: 0 }));
  const hops = (k) => threads[k].items.length - 1;
  for (const thread of threads) for (const item of thread ? thread.items.slice(0, -1) : []) crowd[item.rank].count += 1;
  const labelled = arcs.map((_, k) => k).filter((k) => threads[k] && threads[k].start && threads[k].end && arcs[k].label);
  for (const k of labelled.sort((a, b) => hops(a) - hops(b) || a - b)) {
    const middle = (hops(k) - 1) / 2;
    const taken = (hop) => crowd[threads[k].items[hop].rank].size;
    let best = 0;
    for (let hop = 1; hop < hops(k); hop++) {
      if (taken(hop) < taken(best) || (taken(hop) === taken(best) && Math.abs(hop - middle) < Math.abs(best - middle))) best = hop;
    }
    spot[k] = threads[k].items[best].rank;
    bands[spot[k]] = Math.max(bands[spot[k]], arcs[k].label.along);
    crowd[spot[k]].size += arcs[k].label.across;
  }
  return { sizes: [...sizes], arcs, back, rank, ranks, loops, own, threads, rows, spot, bands, crowd };
}

/** Gives a node of a plan another size. */
function resize(made, node, size) {
  made.sizes[node] = size;
  made.own[node].size = size.across;
}

/** How long a rank is along the direction: as long as its longest node, or the longest label on a node's link to itself. */
const band = (made, row) => Math.max(...row.filter((item) => item.node >= 0).map((item) => Math.max(made.sizes[item.node].along, ...made.loops[item.node].map((k) => (made.arcs[k].label ? made.arcs[k].label.along : 0)))));

/** How far a link runs square to a node's edge before it may turn, at a gap between ranks of `rank`. */
const leadAt = (rank) => Math.min(LEAD, Math.floor(rank / 4));

/**
 * How long the gap after a rank is, apart from its band of labels: the gap asked for, or as much more as
 * the links that cross it need to slant one after another without closing up on each other, twice over
 * where a band of labels halves the gap.
 */
const gapAfter = (made, rank, gap) => Math.max(gap, 2 * leadAt(gap) + made.crowd[rank].count * (made.bands[rank] > 0 ? 2 : 1));

/** How broad the fullest band of labels is, packed as close as the gaps allow: its labels, and the links that cross it beside them. */
const fullest = (made, spacing) => made.crowd.reduce((most, { size, count }, after) => (made.bands[after] > 0 ? Math.max(most, size + (count - 1) * spacing.lane) : most), 0);

/**
 * The room a plan takes at some gaps, packed as close as they allow: how long its ranks, the bands of labels
 * between them and the gaps come to, and how broad its fullest rank or its fullest band of labels is. The
 * length turns on the gap between ranks alone, and the breadth on the gap between nodes alone. The length
 * is exact. The breadth is exact while no band of labels is broader than the ranks; one that is may reach
 * past them further on one side than the other, and the whole then be broader than this by that much.
 * (A band of labels, `made.bands`, and a count of the links that cross, `made.crowd`, are kept for every gap.)
 *
 * @returns {Room}
 */
function extent(made, gap) {
  const spacing = spaced(gap.node);
  const along = made.rows.reduce((sum, row) => sum + band(made, row), 0) + made.bands.reduce((sum, one, after) => sum + one + gapAfter(made, after, gap.rank), 0);
  return { along, across: Math.max(made.rows.length ? breadth(made.rows, spacing) : 0, fullest(made, spacing)) };
}

/**
 * Places a plan: every node's corner and every link's points, as [along, across] pairs from 0, 0. A link's
 * points run from its `from` to its `to`. The ranks are no broader than `limit` if they can be packed into
 * it, and with their bands of labels no broader than `most` if those can.
 *
 * @returns {{corners: number[][], paths: number[][][], middles: (number[]|null)[], size: Room}} `corners` by
 *   node, the rest by link; `middles` holds the middle of a label's room, for a link that has one; `size`
 *   is the room all of it takes
 */
function place(made, gap, limit, most = Infinity) {
  const { rows, own, sizes, arcs } = made;
  const spacing = spaced(gap.node);
  if (rows.length) settle(rows, spacing, Math.max(limit, breadth(rows, spacing)));
  // The ranks, each as a strip along the direction, a band of labels after it where one is kept.
  let length = 0;
  const strips = rows.map((row, at) => {
    const strip = { start: length, size: band(made, row) };
    length += strip.size + (at + 1 < rows.length ? gapAfter(made, at, gap.rank) + made.bands[at] : 0);
    return strip;
  });
  const corners = own.map((item, node) => [strips[item.rank].start + Math.floor((strips[item.rank].size - sizes[node].along) / 2), item.at - item.size / 2]);
  const broad = rows.length ? span(rows)[1] : 0;
  /** The links, with the bands of labels reaching from `lo` to `hi`, and from where to where the whole then reaches across. */
  const drawn = (lo, hi) => {
    const { paths, middles } = routed(made, strips, corners, gap.rank, spacing, length, lo, hi);
    // A node's links to itself: out of the side after the node across the direction, round, and back into the
    // same side. A later one loops outside an earlier one, past its label, and all leave between the node's corners.
    made.loops.forEach((mine, node) => {
      const edge = corners[node][1] + sizes[node].across;
      const middle = corners[node][0] + sizes[node].along / 2;
      let reach = 0;
      mine.forEach((k, nth) => {
        const label = arcs[k].label ? arcs[k].label.across : 0;
        const half = (nth + 1) * Math.min(PORT, sizes[node].along / 2 / mine.length);
        reach += LOOP + label / 2;
        paths[k] = [[middle + half, edge], [middle + half, edge + reach], [middle - half, edge + reach], [middle - half, edge]];
        if (arcs[k].label) middles[k] = [middle, edge + reach];
        reach += label / 2;
      });
    });
    arcs.forEach((arc, k) => made.back[k] && paths[k].reverse());
    const rooms = middles.map((middle, k) => (middle ? [middle[1] - arcs[k].label.across / 2, middle[1] + arcs[k].label.across / 2] : [0, 0]));
    // A link that gives way to a label may pass before the first node as well as after the last.
    const reached = paths.flat().map((point) => point[1]);
    const low = Math.min(0, ...reached, ...rooms.map((room) => room[0]));
    const high = Math.max(broad, ...reached, ...rooms.map((room) => room[1]));
    return { paths, middles, low, high };
  };
  // A band of labels goes where its links are. Only if the whole is then broader than `most`, and need not
  // be, are the bands kept to as much past the ranks on either side as `most` leaves.
  let all = drawn(-Infinity, Infinity);
  if (all.high - all.low > most && fullest(made, spacing) <= most) all = drawn(-Math.floor(Math.max(0, most - broad) / 2), broad + Math.ceil(Math.max(0, most - broad) / 2));
  // The whole starts at 0: a label that reaches before the first node moves everything over.
  for (const point of [...corners, ...all.paths.flat(), ...all.middles.filter(Boolean)]) point[1] -= all.low;
  return { corners, paths: all.paths, middles: all.middles, size: { along: length, across: all.high - all.low } };
}

// ───────────── fitting the bounds ─────────────

/** The widest gap from `most` down to `least` that `fits`, on whole pixels below `most`; `least` when none does. */
function widest(most, least, fits) {
  if (fits(most)) return most;
  let low = Math.ceil(least);
  let high = Math.ceil(most) - 1;
  if (low > high || !fits(low)) return least;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * The gaps to draw with: the ones asked for, or with bounds the widest ones, down to `floor`, at which the
 * whole measures no more than the bounds. The rank gap and the node gap are tightened apart, each only as
 * far as its own side of the bounds asks.
 *
 * @param {(gap: {rank: number, node: number}) => Room} measure the room the whole takes at some gaps
 */
function tightened(gap, floor, bounds, measure) {
  if (!bounds) return { rank: gap.rank, node: gap.node };
  const rank = widest(gap.rank, Math.min(floor.rank, gap.rank), (g) => measure({ rank: g, node: gap.node }).along <= bounds.along);
  return { rank, node: widest(gap.node, Math.min(floor.node, gap.node), (g) => measure({ rank, node: g }).across <= bounds.across) };
}

// ───────────── the layout ─────────────

/**
 * Lays out a graph.
 *
 * @param {object} graph
 * @param {Box[]} graph.nodes the nodes with their sizes; the order they are given in decides whatever the links leave open
 * @param {Link[]} graph.links two nodes may be linked more than once, either way, and a node to itself
 * @param {{id: string, label?: Size}[]} [graph.groups] the size of a group's name, for a group whose box is to
 *   keep room for it: a row above its nodes, and a box at least as wide as the name
 * @param {"right"|"down"} [graph.direction] the way the ranks follow one another
 * @param {{rank: number, node: number, pad?: number}} graph.gap the room between one rank and the next, and between
 *   two nodes in a rank; `pad` is the room between a group's box and what stands in it (the node gap, if not given)
 * @param {Size|null} [graph.bounds] the room to fit into, by tightening the gaps
 * @param {{rank: number, node: number}} [graph.floor] the least the gaps may be tightened to
 * @returns {{nodes: Placed[], links: Route[], groups: Area[], width: number, height: number, fits: boolean, gap: {rank: number, node: number}}}
 *   the nodes and the links in the order given, and the groups in the order their first nodes were; the size
 *   of the whole, which starts at 0, 0 and holds every node, box, route and label; whether that is inside the
 *   bounds (`true` without bounds); and the gaps it was drawn with
 * @throws {Error} when two nodes share an id, a link names a node that was not given, the direction is not one,
 *   or a node, a label, a group's name or the gap has no size
 */
export function layout({ nodes, links, groups = [], direction = "right", gap, bounds = null, floor = FLOOR }) {
  if (direction !== "right" && direction !== "down") throw new Error(`layout: "${direction}" is not a direction`);
  if (![gap?.rank, gap?.node, gap?.pad ?? 0].every(Number.isFinite)) throw new Error("layout: the gap has no size: its rank and its node are numbers, and its pad if it has one");
  const unsized = groups.find((group) => group.label && !sized(group.label));
  if (unsized) throw new Error(`layout: the name of the group "${unsized.id}" has no size: its width and height are numbers`);
  const down = direction === "down";
  const ends = read(nodes, links);
  const roomOf = (size) => (down ? { along: size.height, across: size.width } : { along: size.width, across: size.height });
  // A group's name stands over its nodes: along the direction when that is down, across it otherwise.
  const [over, beside] = down ? ["along", "across"] : ["across", "along"];
  const sizes = nodes.map(roomOf);
  const labels = links.map((link) => (link.label ? roomOf(link.label) : null));
  const pad = gap.pad ?? gap.node;
  const within = bounds && roomOf(bounds);

  // Who stands where. One level up, a seat for every area and for every node in none, in the order given.
  const areas = [];
  const named = new Map();
  const seats = [];
  const seat = [];
  const member = [];
  const grouped = (node) => node.group !== undefined && node.group !== null && node.group !== "";
  nodes.forEach((node, i) => {
    if (!grouped(node)) {
      seat[i] = seats.push(sizes[i]) - 1;
      return;
    }
    if (!named.has(node.group)) {
      const name = groups.find((group) => group.id === node.group);
      const title = name && name.label ? roomOf(name.label) : { along: 0, across: 0 };
      named.set(node.group, areas.push({ id: node.group, seat: seats.push({ along: 0, across: 0 }) - 1, title, nodes: [], arcs: [] }) - 1);
    }
    const mine = areas[named.get(node.group)];
    seat[i] = mine.seat;
    member[i] = mine.nodes.push(i) - 1;
  });
  const home = nodes.map((node) => (grouped(node) ? named.get(node.group) : -1));

  // A link between two nodes of one area is that area's; any other is laid out one level up, between seats.
  const above = [];
  const where = links.map((link, k) => {
    const { from, to } = ends[k];
    if (home[from] >= 0 && home[from] === home[to]) return { area: home[from], slot: areas[home[from]].arcs.push({ from: member[from], to: member[to], label: labels[k] }) - 1 };
    return { area: -1, slot: above.push({ from: seat[from], to: seat[to], label: labels[k] }) - 1 };
  });
  const loose = within ? Math.max(1, Math.floor((within.across + gap.node) / (Math.max(0, ...sizes.map((size) => size.across)) + gap.node))) : Infinity;
  const outer = plan(seats, above, loose);
  // Inside its area, such a link runs from its node out to the box's edge: the far edge, or the near one for a return.
  const stubs = links.map((link, k) => {
    if (where[k].area >= 0) return null;
    const back = outer.back[where[k].slot];
    const { from, to } = ends[k];
    return {
      from: home[from] >= 0 ? areas[home[from]].arcs.push({ from: member[from], to: OUT, label: null, back }) - 1 : -1,
      to: home[to] >= 0 ? areas[home[to]].arcs.push({ from: OUT, to: member[to], label: null, back }) - 1 : -1,
    };
  });
  const inner = areas.map((area) => plan(area.nodes.map((i) => sizes[i]), area.arcs));

  // The gaps that fit: a box is as big as what stands in it, its padding, and the room for its name.
  const boxed = (area, inside) => resize(outer, area.seat, { [over]: inside[over] + area.title[over] + 2 * pad, [beside]: Math.max(inside[beside], area.title[beside]) + 2 * pad });
  const measure = (at) => {
    areas.forEach((area, a) => boxed(area, extent(inner[a], at)));
    return extent(outer, at);
  };
  const inset = (area) => ({ [over]: pad + area.title[over], [beside]: pad });
  /** Everything placed, at the widest gaps that measure no more than `into`. */
  const drawn = (into) => {
    const fit = tightened(gap, floor, into, measure);
    // Inside the boxes first, each as narrow as it packs; then the boxes, each link meeting its box where it came out.
    const insides = inner.map((made) => place(made, fit, 0));
    areas.forEach((area, a) => boxed(area, insides[a].size));
    links.forEach((link, k) => {
      const thread = where[k].area < 0 ? outer.threads[where[k].slot] : null;
      if (!thread) return;
      const back = outer.back[where[k].slot];
      for (const end of ["from", "to"]) {
        const a = home[ends[k][end]];
        if (a < 0) continue;
        const path = insides[a].paths[stubs[k][end]];
        const edge = end === "from" ? path[path.length - 1] : path[0];
        pinned(thread, (end === "from") !== back ? "first" : "last", inset(areas[a]).across + edge[1] - outer.sizes[areas[a].seat].across / 2);
      }
    });
    return { fit, insides, whole: place(outer, fit, within ? within.across : Infinity, within ? within.across : Infinity) };
  };
  // A measure is a close guess where labels are broader than what they stand between. If what was placed
  // came out broader than the bounds, and the gap between nodes can still tighten, it is placed again at
  // gaps that measure that much less.
  let { fit, insides, whole } = drawn(within);
  for (let again = 0; again < 2 && within && whole.size.across > within.across && fit.node > Math.min(floor.node, gap.node); again++) {
    ({ fit, insides, whole } = drawn({ along: within.along, across: measure(fit).across - (whole.size.across - within.across) }));
  }

  // Everything in one frame, [along, across]: what stands in a box moves with the box.
  const origin = areas.map((area) => [whole.corners[area.seat][0] + inset(area).along, whole.corners[area.seat][1] + inset(area).across]);
  const moved = (a, path) => path.map(([along, across]) => [along + origin[a][0], across + origin[a][1]]);
  const corners = nodes.map((node, i) => (home[i] < 0 ? whole.corners[seat[i]] : moved(home[i], [insides[home[i]].corners[member[i]]])[0]));
  const paths = links.map((link, k) => {
    const { area, slot } = where[k];
    if (area >= 0) return moved(area, insides[area].paths[slot]);
    const [from, to] = [home[ends[k].from], home[ends[k].to]];
    return [...(from >= 0 ? moved(from, insides[from].paths[stubs[k].from]) : []), ...whole.paths[slot], ...(to >= 0 ? moved(to, insides[to].paths[stubs[k].to]) : [])];
  });
  const spots = links.map((link, k) => {
    const { area, slot } = where[k];
    const spot = (area >= 0 ? insides[area] : whole).middles[slot];
    return spot && area >= 0 ? moved(area, [spot])[0] : spot;
  });

  // The whole starts at 0, 0: a label or a link that reaches before the first node moves everything over.
  const low = [0, 0];
  const high = [0, 0];
  const reach = ([along, across], size = { along: 0, across: 0 }) => {
    [low[0], low[1]] = [Math.min(low[0], along), Math.min(low[1], across)];
    [high[0], high[1]] = [Math.max(high[0], along + size.along), Math.max(high[1], across + size.across)];
  };
  corners.forEach((corner, i) => reach(corner, sizes[i]));
  areas.forEach((area) => reach(whole.corners[area.seat], outer.sizes[area.seat]));
  paths.forEach((path) => path.forEach((point) => reach(point)));
  spots.forEach((spot, k) => spot && reach([spot[0] - labels[k].along / 2, spot[1] - labels[k].across / 2], labels[k]));
  const turned = ([along, across]) => (down ? { x: across - low[1], y: along - low[0] } : { x: along - low[0], y: across - low[1] });
  const [width, height] = down ? [high[1] - low[1], high[0] - low[0]] : [high[0] - low[0], high[1] - low[1]];

  // A node's rank counts the ranks of the areas before its own, and its order runs across the direction.
  const steps = nodes.map((node, i) => outer.rank[seat[i]] * (nodes.length + 1) + (home[i] < 0 ? 0 : inner[home[i]].rank[member[i]]));
  const ranks = [...new Set(steps)].sort((a, b) => a - b);
  const placed = nodes.map((node, i) => {
    const order = nodes.filter((other, j) => steps[j] === steps[i] && (corners[j][1] < corners[i][1] || (corners[j][1] === corners[i][1] && j < i))).length;
    return { id: node.id, ...turned(corners[i]), width: node.width, height: node.height, rank: ranks.indexOf(steps[i]), order };
  });
  const routes = links.map((link, k) => {
    const { area, slot } = where[k];
    const back = (area >= 0 ? inner[area] : outer).back[slot];
    const points = tidy(paths[k].map(turned));
    // A label's room is crossed straight along the direction, or against it by a return or the far side of a loop.
    const against = back || link.from === link.to;
    const middle = spots[k] ? { ...turned(spots[k]), angle: down ? (against ? -Math.PI / 2 : Math.PI / 2) : against ? Math.PI : 0 } : halfway(points);
    return { from: link.from, to: link.to, points, back, middle };
  });
  // A box's name stands in its first corner, or further along the row kept for it where a link comes through that corner.
  const clear = spaced(fit.node).lane;
  const boxes = areas.map((area, a) => {
    const size = outer.sizes[area.seat];
    const corner = whole.corners[area.seat];
    const row = size.across - 2 * pad;
    const through = down ? links.flatMap((link, k) => (where[k].area < 0 ? paths[k] : [])).filter(([along, across]) => along === corner[0] && across >= origin[a][1] && across <= origin[a][1] + row).map(([, across]) => across - origin[a][1]) : [];
    const free = (from) => from + area.title.across <= row && through.every((across) => across <= from - clear || across >= from + area.title.across + clear);
    const along = [0, ...through.map((across) => across + clear).sort((p, q) => p - q)].find(free) ?? 0;
    return {
      id: area.id,
      ...turned(corner),
      width: down ? size.across : size.along,
      height: down ? size.along : size.across,
      label: turned([corner[0] + pad, corner[1] + pad + along]),
    };
  });
  return { nodes: placed, links: routes, groups: boxes, width, height, fits: !bounds || (width <= bounds.width && height <= bounds.height), gap: fit };
}
