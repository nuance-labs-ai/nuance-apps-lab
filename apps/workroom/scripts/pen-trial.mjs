/**
 * What only a browser shows of the vanishing pen and of the board's ink, measured on the built page read from
 * disk: no server, no port, no key and no call. One line is printed for each thing held, "ok" or "not ok";
 * "seen" is a thing measured and written down, not held; "not run" says what was left out and why.
 *
 *   node scripts/pen-trial.mjs [a b c d e f] [--build ./public] [--out ./artifacts/workroom/pen-trial] [--hooked <build>]
 *
 *   a  The vanishing ink is under the pointer, to a pixel. Chromium, 1280 by 800 at one device pixel and 1920
 *      by 1080 at two, the stage flat and held in depth: the browser's own pointer makes a dot at each of 13
 *      places over her panel, the seam, the canvas, the tabs and the floor, and each dot's middle is found in
 *      a picture (the page pictured with the ink and without). And while the stage folds either way, on the
 *      page's clock stepped 16 ms a frame: each dot is made where a cell of the sheet is seen in that frame.
 *   b  It is gone to the pixel. The same ring three times on the page's clock, seven seconds after each: two
 *      pictures after the second against two after the third, no pixel apart; nothing left in #pen-ink; the
 *      canvas's and her panel's markup as before the first. Between: whole at 0.1 and 1.6 s after the lift,
 *      going at 1.9 and 2.2, no element of it at 2.4. With less motion asked for: whole at 2.2, gone at 2.4.
 *   c  The same two for the board's own ink, which is kept in the board's measure: three straight strokes of
 *      the board's pen through 13 places, the ink's middle found in a picture at each; read again after the
 *      stage has folded, at the places where the board's own points are then seen; and after Undo the canvas
 *      is to the pixel what it was before the strokes (what differs outside the canvas is counted and
 *      written down).
 *   d  Her line under her cursor, and no carry. The pen demo played from the picker: at every frame the page
 *      is given (every frame the browser makes, and every second one), where the browser draws her cursor
 *      and where the ink it draws ends, for her ring and her word. With --hooked (a build of the same source
 *      with one line more, which shows the page's desk to this script: see HOOK below) her calls are made as
 *      a live call's are: two rings in one paced step, a ring with the person moving the board's view as it
 *      ends, and (written down, not held) a ring the person draws into.
 *   e  The other engine. WebKit as Playwright builds it: the dots of (a) by the browser's own boxes; and the
 *      page filmed while the stage turns to depth and back with bands of ink standing (drawn anew before
 *      each turn: a mark stands 1.7 s), the film's frames read in Chromium at places on the ink over her
 *      panel, over the canvas, over the bare floor and over the floor's mirror of each. Held as ink or not
 *      ink at each place in every frame of a turn; not held to a pixel (that engine's pictures draw the
 *      turned stage flat, and a film's colour is coarser than the page's).
 *   f  Rings a hand draws, 10, 20 and 40 px outside a thing, read through the real views and the real plane:
 *      a cell, a row, a column and a block of the sheet (the budget demo), lines of a file (the sign-up page's
 *      demo), items and a group of the board (the pen demo), the stage flat and held in depth. The row that
 *      shows what the page heard is held to the thing itself at 10 and at 20 px; at 40 it is written down.
 *      For the sheet and the file the numbers behind each reading are written down too: the ring's box on
 *      the canvas's surface, what the desk's rule draws it in by, and what would read the thing alone.
 *
 * HOOK: the one line a hooked build has more than the app, in src/app.js after `let session = null;`:
 *     window.__probe = { desk, pen: () => pen };
 * It is no part of the app. `node scripts/pen-trial.mjs d --hooked <folder of that build>`.
 *
 * The page must be built (npm run build).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium, webkit } from "playwright";

import { read } from "./pen-pixels.mjs";
import { ORIGIN, serve } from "./pen-serve.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    build: { type: "string", default: fileURLToPath(new URL("../public/", import.meta.url)) },
    out: { type: "string", default: "./artifacts/workroom/pen-trial" },
    hooked: { type: "string" },
  },
});
const PARTS = positionals.length ? positionals : ["a", "b", "c", "d", "e", "f"];
const BUILD = resolve(values.build);
const OUT = resolve(values.out);
mkdirSync(OUT, { recursive: true });
const BOARD = "#desk-panel-board";
/** The two windows the brief asks for: a size, and device pixels to a pixel. */
const WINDOWS = [[{ width: 1280, height: 800 }, 1], [{ width: 1920, height: 1080 }, 2]];
/** A mark is gone 2.35 s after the pen lifts. */
const GONE_MS = 2500;

let failed = 0;
let held = 0;
function check(ok, words) {
  held += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok" : "not ok"}  ${words}`);
}
const seen = (words) => console.log(`seen  ${words}`);
const notRun = (words) => console.log(`not run  ${words}`);
const keep = (name, png) => writeFileSync(join(OUT, `${name}.png`), png);
const round = (n, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

const launch = (engine) => (engine === "webkit" ? webkit.launch() : chromium.launch({ channel: "chromium", args: ["--hide-scrollbars", "--force-color-profile=srgb"] }));

/**
 * The built page in a window of its own, read from disk.
 *
 * @param {import("playwright").Browser} browser
 * @param {{width: number, height: number}} size
 * @param {number} density
 * @param {{clock?: boolean, still?: boolean, build?: string, film?: string, init?: [Function, unknown]}} [how]
 *   `clock`: the page's clock is this script's, stepped by `run`. `still`: less motion is asked for.
 */
async function open(browser, size, density = 1, how = {}) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, colorScheme: "light", ...(how.still ? { reducedMotion: "reduce" } : {}), ...(how.film ? { recordVideo: { dir: how.film, size } } : {}) });
  const refused = await serve(context, how.build ?? BUILD);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    // WebKit, handed a build by routing, cannot load the pictures of its own media controls and says so: those lines are the engine's.
    if (message.type() === "error" && !/^Failed to load resource|^Button failed to load, iconName = /.test(message.text())) errors.push(message.text());
  });
  if (how.init) await page.addInitScript(how.init[0], how.init[1]);
  if (how.clock) await page.clock.install({ time: new Date("2026-11-20T10:00:00") });
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector("#instruments button");
  if (how.clock) {
    await page.waitForTimeout(400);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 200);
  }
  /** The page's clock run on, a frame of 16 ms at a time. */
  const run = async (ms) => {
    for (let left = ms; left > 0; left -= 16) await page.clock.runFor(Math.min(16, left));
  };
  return { context, page, errors, refused, run };
}

/** The stage held in a pose by the bar's control, and come to rest there. With `run`, on the page's clock as this script steps it. */
async function hold(page, pose, run = null) {
  await page.click(`#pose button[data-pose="${pose}"]`);
  const rests = () => page.evaluate((to) => document.getElementById("stage").dataset.rest === to && document.getElementById("stage").dataset.moving === "false", pose);
  if (run) {
    for (let n = 0; n < 400 && !(await rests()); n += 1) await run(16);
    await run(320);
  } else {
    await page.waitForFunction((to) => document.getElementById("stage").dataset.rest === to && document.getElementById("stage").dataset.moving === "false", pose, { timeout: 15_000 });
    await page.waitForTimeout(500);
  }
}

/** Where things stand in the window, as they are drawn now. */
const boxes = (page, ids = ["persona", "canvas", "surface", "dock", "pen-ink", "instruments"]) =>
  page.evaluate(
    (list) =>
      Object.fromEntries(
        list.map((id) => {
          const box = document.getElementById(id).getBoundingClientRect();
          return [id, { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height }];
        }),
      ),
    ids,
  );

/** One stroke of the browser's own pointer through places of the window, a few whole pixels a move, as a hand's goes. */
async function stroke(page, places, step = 4) {
  const whole = places.map(([x, y]) => [Math.round(x), Math.round(y)]);
  await page.mouse.move(whole[0][0], whole[0][1]);
  await page.mouse.down();
  for (let n = 1; n < whole.length; n += 1) {
    const [fromX, fromY] = whole[n - 1];
    const [toX, toY] = whole[n];
    const moves = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY) / step));
    for (let k = 1; k <= moves; k += 1) await page.mouse.move(Math.round(fromX + ((toX - fromX) * k) / moves), Math.round(fromY + ((toY - fromY) * k) / moves));
  }
  await page.mouse.up();
}

/** A ring as a hand draws one round a box of the window: an oval that passes `pad` pixels outside its sides, and comes back to where it began. */
function around(box, pad) {
  const count = Math.max(36, Math.round((box.width + box.height) / 8));
  return Array.from({ length: count + 1 }, (_, n) => [(box.left + box.right) / 2 + (box.width / 2 + pad) * Math.cos((n / count) * 2 * Math.PI - 2.4), (box.top + box.bottom) / 2 + (box.height / 2 + pad) * Math.sin((n / count) * 2 * Math.PI - 2.4)]);
}

/** The page pictured with something shown and with it not shown: `selector`'s element is hidden for the second. */
async function withAndWithout(page, selector) {
  const withIt = await page.screenshot({ type: "png" });
  await page.evaluate((sel) => (document.querySelector(sel).style.visibility = "hidden"), selector);
  const without = await page.screenshot({ type: "png" });
  await page.evaluate((sel) => (document.querySelector(sel).style.visibility = ""), selector);
  return [withIt, without];
}

/**
 * What two pictures of one size differ by, pixel by pixel: how much (the most a channel differs), as one
 * number a pixel.
 */
function difference(a, b) {
  const [p, q] = [read(a), read(b)];
  const by = new Uint8Array(p.wide * p.tall);
  for (let n = 0; n < by.length; n += 1) {
    const i = n * p.channels;
    by[n] = Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2]));
  }
  return { wide: p.wide, tall: p.tall, by };
}

/**
 * The separate patches of a difference (pixels that differ by more than `floor`, joined to their neighbours),
 * each with its middle, every pixel weighed by how much it differs: in pixels of the window (a pixel's own
 * middle is half a pixel in from its corner).
 */
function patches(diff, density, floor = 24) {
  const { wide, tall, by } = diff;
  const done = new Uint8Array(by.length);
  const found = [];
  for (let n = 0; n < by.length; n += 1) {
    if (done[n] || by[n] <= floor) continue;
    let [sum, sumX, sumY, count] = [0, 0, 0, 0];
    const stack = [n];
    done[n] = 1;
    while (stack.length) {
      const m = stack.pop();
      const [x, y] = [m % wide, Math.floor(m / wide)];
      sum += by[m];
      sumX += by[m] * (x + 0.5);
      sumY += by[m] * (y + 0.5);
      count += 1;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const [ax, ay] = [x + dx, y + dy];
          if (ax < 0 || ay < 0 || ax >= wide || ay >= tall) continue;
          const k = ay * wide + ax;
          if (!done[k] && by[k] > floor) {
            done[k] = 1;
            stack.push(k);
          }
        }
      }
    }
    if (count >= 4) found.push({ x: sumX / sum / density, y: sumY / sum / density, pixels: count });
  }
  return found;
}

/**
 * The middle of what differs across a line drawn through a place: along a short run of pixels through the
 * place, upright (for a line that runs across) or level (for one that runs down), each pixel weighed by how
 * much it differs. Answers how far that middle is from the place, in pixels of the window; Infinity where
 * nothing differs there.
 */
function across(diff, density, [x, y], upright, reach = 9) {
  const [cx, cy] = [x * density, y * density];
  let [sum, moment] = [0, 0];
  // A band three device pixels thick, so that one pixel's smoothing does not decide it.
  for (let off = -1; off <= 1; off += 1) {
    for (let step = -reach * density; step <= reach * density; step += 1) {
      const [px, py] = upright ? [Math.floor(cx) + off, Math.floor(cy + step)] : [Math.floor(cx + step), Math.floor(cy) + off];
      if (px < 0 || py < 0 || px >= diff.wide || py >= diff.tall) continue;
      const weight = diff.by[py * diff.wide + px];
      if (weight <= 24) continue;
      sum += weight;
      moment += weight * ((upright ? py : px) + 0.5);
    }
  }
  return sum ? Math.abs(moment / sum - (upright ? cy : cx)) / density : Infinity;
}

/**
 * How many pixels of two states differ, each state given as pictures of it: a pixel differs only if no picture
 * of the one has what a picture of the other has there. With `within` (a box of the picture's own pixels:
 * left, top, right, bottom) the pixels outside it are counted apart, with the most any of them differs by.
 */
function apartAll(as, bs, within = null) {
  const [ps, qs] = [as.map(read), bs.map(read)];
  let count = 0;
  let first = null;
  let box = null;
  let [outside, most] = [0, 0];
  const { wide, tall, channels } = ps[0];
  for (let n = 0; n < wide * tall; n += 1) {
    const i = n * channels;
    let least = 255;
    for (const p of ps) for (const q of qs) least = Math.min(least, Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2])));
    if (!least) continue;
    const [x, y] = [n % wide, Math.floor(n / wide)];
    if (within && (x < within[0] || y < within[1] || x >= within[2] || y >= within[3])) {
      outside += 1;
      most = Math.max(most, least);
      continue;
    }
    count += 1;
    first ??= [x, y];
    box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + 1), Math.max(box[3], y + 1)] : [x, y, x + 1, y + 1];
  }
  return { count, first, box, outside, most };
}

// --- a: the vanishing ink under the pointer ---------------------------------------------------------------------

/** Thirteen places of the window over the pen's layer: her panel, the seam, the canvas, the tabs and the floor. */
function thirteen(where, size) {
  const [her, canvas] = [where.persona, where.canvas];
  const on = (box, fx, fy) => [box.left + box.width * fx, box.top + box.height * fy];
  const floor = Math.max(her.bottom, canvas.bottom) + (size.height - Math.max(her.bottom, canvas.bottom)) * 0.45;
  return [
    on(her, 0.25, 0.2), on(her, 0.62, 0.5), on(her, 0.4, 0.85),
    [(her.right + canvas.left) / 2, her.top + her.height * 0.4],
    on(canvas, 0.15, 0.25), on(canvas, 0.5, 0.22), on(canvas, 0.85, 0.3), on(canvas, 0.3, 0.55), on(canvas, 0.7, 0.6), on(canvas, 0.5, 0.86), on(canvas, 0.9, 0.9),
    [where.instruments.left + where.instruments.width * 0.8, where.instruments.top + where.instruments.height / 2],
    [her.left + her.width * 0.2, floor],
  ].map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** The dots standing in the pen's layer, measured: each place against the nearest dot's middle in a picture, and against the browser's own box for the dot. */
async function dotsAt(page, density, places, name) {
  const [inked, bare] = await withAndWithout(page, "#pen-ink");
  keep(name, inked);
  const found = patches(difference(inked, bare), density);
  const offs = places.map(([x, y]) => Math.min(...found.map((dot) => Math.hypot(dot.x - x, dot.y - y)), Infinity));
  const boxed = await page.evaluate(() => [...document.querySelectorAll("#pen-ink path")].map((path) => { const box = path.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; }));
  const byBox = places.map(([x, y]) => Math.min(...boxed.map(([bx, by]) => Math.hypot(bx - x, by - y)), Infinity));
  return { dots: found.length, worst: Math.max(...offs), offs, paths: boxed.length, worstBox: Math.max(...byBox) };
}

async function underThePointer(browser) {
  for (const [size, density] of WINDOWS) {
    const tag = `${size.width}x${size.height}@${density}`;
    const { context, page, errors, run } = await open(browser, size, density, { clock: true });
    await page.click("#pen-toggle");
    for (const pose of ["flat", "depth"]) {
      await hold(page, pose, run);
      const places = thirteen(await boxes(page), size);
      const over = await page.evaluate((list) => list.filter(([x, y]) => document.elementFromPoint(x, y)?.closest("#pen-ink")).length, places);
      for (const [x, y] of places) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.up();
      }
      await run(32);
      const got = await dotsAt(page, density, places, `a-${tag}-${pose}`);
      check(over === 13 && got.dots === 13 && got.worst <= 1, `a  ${tag} ${pose}: 13 dots by the browser's own pointer (${over} of the places over the pen's layer): ${got.dots} dots found in the picture, each one's middle within ${round(got.worst)} px of where the pointer was (held: 1 px); by the browser's own boxes within ${round(got.worstBox, 3)} px`);
      await run(GONE_MS + 200);
    }
    // While the stage folds, either way: a dot every second frame, each made where a cell of the sheet is seen in that frame.
    for (const to of ["flat", "depth"]) {
      await page.click(`#pose button[data-pose="${to}"]`);
      const made = [];
      for (let frame = 0; frame < 400; frame += 1) {
        await run(16);
        const now = await page.evaluate((n) => {
          const stage = document.getElementById("stage");
          // The next place: a cell of the sheet's grid, down a slant of it, found where the browser draws it now.
          const cell = document.querySelector(".sheet-scroll table").rows[2 + (n % 7)].cells[1 + (n % 6)].getBoundingClientRect();
          return { moving: stage.dataset.moving === "true", rest: stage.dataset.rest, depth: Number(document.getElementById("canvas").style.getPropertyValue("--depth")), seen: [Math.round(cell.left + cell.width / 2), Math.round(cell.top + cell.height / 2)] };
        }, made.length);
        if (!now.moving && now.rest === to) break;
        if (frame % 2 === 0 && made.length < 13 && now.moving) {
          await page.mouse.move(now.seen[0], now.seen[1]);
          await page.mouse.down();
          await page.mouse.up();
          made.push({ at: now.seen, depth: now.depth, frame });
        }
      }
      const got = await dotsAt(page, density, made.map((each) => each.at), `a-${tag}-folding-to-${to}`);
      const apartEnough = new Set(made.map((each) => each.at.join())).size;
      check(made.length === 13 && got.dots === apartEnough && got.worst <= 1, `a  ${tag} folding to ${to}: ${made.length} dots made in flight, the clock stepped 16 ms a frame (the canvas ${round(made[0]?.depth ?? 0)} to ${round(made.at(-1)?.depth ?? 0)} of the way to depth), each where a cell of the sheet was seen in that frame: ${got.dots} dots found in the picture (${apartEnough} places apart), each one's middle within ${round(got.worst)} px of where the pointer was sent (held: 1 px); by the browser's own boxes within ${round(got.worstBox, 3)} px`);
      await run(GONE_MS + 200);
    }
    check(errors.length === 0, `a  ${tag}: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }
}

// --- b: gone to the pixel -----------------------------------------------------------------------------------

/** What the pen's layer holds now: its marks, and how many of them are going. */
const layerNow = (page) => page.evaluate(() => ({ marks: document.querySelectorAll("#pen-ink g").length, going: document.querySelectorAll("#pen-ink g[data-going]").length, children: document.getElementById("pen-ink").childElementCount, drawn: !document.getElementById("pen-ink").hidden }));
const markup = (page) => page.evaluate(() => [document.getElementById("surface").innerHTML, document.getElementById("persona").innerHTML, document.getElementById("stage").dataset.pose, document.getElementById("work").dataset.state].join("\n@@\n"));

async function goneToThePixel(browser) {
  const size = WINDOWS[0][0];
  for (const pose of ["flat", "depth"]) {
    const { context, page, errors, run } = await open(browser, size, 1, { clock: true });
    await hold(page, pose, run);
    await page.click("#pen-toggle");
    const where = await boxes(page);
    // (A picture first: the taking of one leaves an empty style attribute on the sheet's text field, which is the driver's doing.)
    await page.screenshot({ type: "png" });
    const before = await markup(page);
    // A ring across the seam: over her panel and over the canvas.
    const ring = around({ left: where.persona.right - 120, right: where.canvas.left + 220, top: where.canvas.top + 160, bottom: where.canvas.top + 330, width: where.canvas.left + 340 - where.persona.right, height: 170 }, 0);
    const pictures = {};
    const between = [];
    for (const n of [1, 2, 3]) {
      await stroke(page, ring, 9);
      if (n === 1) {
        let since = 0;
        for (const until of [100, 1600, 1900, 2200, 2400]) {
          await run(until - since);
          since = until;
          between.push({ at: until, ...(await layerNow(page)) });
        }
        await run(7000 - since);
        keep(`b-${pose}-after-the-first`, await page.screenshot({ type: "png" }));
      } else {
        await run(7000);
        pictures[n] = [await page.screenshot({ type: "png" }), await page.screenshot({ type: "png" })];
      }
    }
    const told = between.map((each) => `${each.at / 1000} s: ${each.marks ? (each.going ? "going" : "whole") : "no element"}`).join(", ");
    check(JSON.stringify(between.map((each) => [each.marks, each.going])) === "[[1,0],[1,0],[1,1],[1,1],[0,0]]", `b  ${pose}: after the lift, on the page's clock: ${told}`);
    const differ = apartAll(pictures[2], pictures[3]);
    const left = await layerNow(page);
    check(differ.count === 0, `b  ${pose}: two pictures seven seconds after the second ring against two after the third: ${differ.count} pixels apart${differ.first ? ` (the first at ${differ.first.join(", ")})` : ""}`);
    check(left.children === 0, `b  ${pose}: #pen-ink holds ${left.children} elements`);
    // With the pen up its layer is drawn and holds nothing; put away, the layer is not drawn.
    await page.keyboard.press("Escape");
    const away = await layerNow(page);
    check(!away.drawn, `b  ${pose}: with the pen put away the layer is ${away.drawn ? "drawn" : "not drawn"}`);
    const after = await markup(page);
    let from = 0;
    while (from < before.length && before[from] === after[from]) from += 1;
    check(after === before, `b  ${pose}: the canvas's and her panel's markup, the stage's pose and her work are what they were before the first ring (${before.length} characters${after === before ? "" : `; they part at ${from}: "${before.slice(from - 60, from + 60)}" against "${after.slice(from - 60, from + 60)}"`})`);
    check(errors.length === 0, `b  ${pose}: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }
  // With less motion asked for: it stands, and goes in one step.
  const { context, page, run } = await open(browser, size, 1, { clock: true, still: true });
  await page.click("#pen-toggle");
  const where = await boxes(page);
  await stroke(page, around({ left: where.canvas.left + 200, right: where.canvas.left + 400, top: where.canvas.top + 200, bottom: where.canvas.top + 300, width: 200, height: 100 }, 0), 9);
  await run(2200);
  const standing = await layerNow(page);
  const opacity = await page.evaluate(() => getComputedStyle(document.querySelector("#pen-ink g")).opacity);
  await run(200);
  const after = await layerNow(page);
  check(standing.marks === 1 && standing.going === 0 && opacity === "1" && after.children === 0, `b  with less motion asked for: 2.2 s after the lift the mark stands whole (${standing.marks} mark, ${standing.going} going, drawn at ${opacity}), and at 2.4 s it is gone (${after.children} elements)`);
  await context.close();
}

// --- c: the board's own ink ------------------------------------------------------------------------------------

/** What the board holds and how it is drawn. */
const boardNow = (page) =>
  page.evaluate((board) => {
    const root = document.querySelector(`${board} .board-root`);
    const matrix = new DOMMatrixReadOnly(getComputedStyle(root.querySelector(".board-world")).transform);
    const hit = root.querySelector(".board-hit").getBoundingClientRect();
    return { tool: root.dataset.tool, camera: { x: matrix.e, y: matrix.f, scale: matrix.a }, ink: [...root.querySelectorAll(".board-ink [data-id]")].map((node) => node.getAttribute("data-id")), hit: { left: hit.left, top: hit.top, width: hit.width, height: hit.height }, says: root.querySelector(".board-says").hidden ? "" : root.querySelector(".board-says").textContent };
  }, BOARD);

/** Three straight strokes over the board as it is drawn, through 13 places in all: one across, one on a slant, one down. */
function strokes(hit) {
  const on = (fx, fy) => [Math.round(hit.left + hit.width * fx), Math.round(hit.top + hit.height * fy)];
  const along = (from, to, count) => Array.from({ length: count }, (_, n) => [Math.round(from[0] + ((to[0] - from[0]) * n) / (count - 1)), Math.round(from[1] + ((to[1] - from[1]) * n) / (count - 1))]);
  return [
    { places: along(on(0.14, 0.3), on(0.54, 0.3), 5), upright: true },
    { places: along(on(0.18, 0.46), on(0.6, 0.62), 4), upright: true },
    { places: along(on(0.72, 0.3), on(0.72, 0.72), 4), upright: false },
  ];
}

/** Where places of the board's own layer (its pixels, as the pointer's events gave them) are seen in the window now. */
const seenNow = (page, points) =>
  page.evaluate(
    ([board, list]) => {
      const root = document.querySelector(`${board} .board-root`);
      const lead = document.createElement("i");
      lead.style.cssText = "position:absolute;inline-size:0;block-size:0;pointer-events:none";
      root.append(lead);
      const answers = list.map(([x, y]) => {
        lead.style.left = `${x}px`;
        lead.style.top = `${y}px`;
        const box = lead.getBoundingClientRect();
        return [box.left, box.top];
      });
      lead.remove();
      return answers;
    },
    [BOARD, points],
  );

async function boardInk(browser) {
  for (const [size, density] of WINDOWS) {
    const tag = `${size.width}x${size.height}@${density}`;
    const { context, page, errors } = await open(browser, size, density);
    await page.click("#desk-tab-board");
    await hold(page, "flat");
    // Every place the board hears the pointer at: the window's point, and the point of the board's own layer.
    await page.evaluate((board) => {
      window.heard = [];
      const hit = document.querySelector(`${board} .board-hit`);
      for (const type of ["pointerdown", "pointermove", "pointerup"]) hit.addEventListener(type, (event) => window.heard.push([event.clientX, event.clientY, event.offsetX, event.offsetY]), true);
    }, BOARD);
    for (const [pose, other] of [["flat", "depth"], ["depth", "flat"]]) {
      await hold(page, pose);
      await page.mouse.move(2, 2);
      const bare = [await page.screenshot({ type: "png" }), await page.screenshot({ type: "png" })];
      await page.click(`${BOARD} .board-tool-pen`);
      const lines = strokes((await boardNow(page)).hit);
      await page.evaluate(() => (window.heard = []));
      for (const line of lines) await stroke(page, line.places, 3);
      await page.mouse.move(2, 2);
      await page.waitForTimeout(300);
      const drawn = await page.screenshot({ type: "png" });
      keep(`c-${tag}-${pose}-drawn`, drawn);
      const now = await boardNow(page);
      const diff = difference(drawn, bare[0]);
      const offs = lines.flatMap((line) => line.places.map((place) => across(diff, density, place, line.upright)));
      check(now.ink.length === 3 && Math.max(...offs) <= 1, `c  ${tag} ${pose}: three strokes of the board's pen through 13 places are ${now.ink.length} lines on the board; in the picture the ink's middle is within ${round(Math.max(...offs))} px of each place the pointer went through (held: 1 px; ${offs.map((off) => round(off)).join(", ")})`);
      // The same places in the board's own layer, as the board heard the pointer there.
      const heard = await page.evaluate(() => window.heard);
      const own = lines.flatMap((line) => line.places.map(([x, y]) => heard.find((each) => each[0] === x && each[1] === y)));
      if (own.some((each) => !each)) {
        check(false, `c  ${tag} ${pose}: the board heard the pointer at each of the 13 places (${own.filter(Boolean).length})`);
      } else {
        // The stage folds; the ink is the board's, and turns with it: read again where the board's own points are now seen.
        await hold(page, other);
        await page.mouse.move(2, 2);
        const places = await seenNow(page, own.map((each) => [each[2], each[3]]));
        const [inked, without] = await withAndWithout(page, `${BOARD} .board-ink`);
        keep(`c-${tag}-${pose}-then-${other}`, inked);
        const again = difference(inked, without);
        const uprights = lines.flatMap((line) => line.places.map(() => line.upright));
        const offsAgain = places.map((place, n) => across(again, density, place, uprights[n]));
        const moved = Math.max(...places.map((place, n) => Math.hypot(place[0] - own[n][0], place[1] - own[n][1])));
        check(Math.max(...offsAgain) <= 1.5, `c  ${tag} drawn ${pose}, read again with the stage ${other}: the board's own 13 points are now seen up to ${round(moved, 1)} px from where the pointer was, and the ink's middle is within ${round(Math.max(...offsAgain))} px of each (held: 1.5 px)`);
        await hold(page, pose);
      }
      // Undo, three times: the person's own steps. The board is to the pixel what it was.
      for (let n = 0; n < 3; n += 1) await page.click(`${BOARD} .board-tool-undo`);
      await page.click(`${BOARD} .board-tool-pen`);
      await page.mouse.move(2, 2);
      await page.waitForTimeout(600);
      const after = await boardNow(page);
      const undone = [await page.screenshot({ type: "png" }), await page.screenshot({ type: "png" })];
      keep(`c-${tag}-${pose}-undone`, undone[0]);
      // Held: the canvas, as the browser draws it (the box round it). Outside it nothing of the board is drawn: counted and written down.
      const panel = (await boxes(page)).canvas;
      const differ = apartAll(bare, undone, [panel.left, panel.top, panel.right, panel.bottom].map((edge) => Math.round(edge * density)));
      check(after.ink.length === 0 && after.tool === "none" && differ.count === 0, `c  ${tag} ${pose}: Undo three times takes the three lines (${after.ink.length} left), and with the pen down again the canvas is to the pixel what it was before them (${differ.count} pixels apart${differ.box ? `, in the box ${differ.box.join(", ")}` : ""})`);
      if (differ.outside) seen(`c  ${tag} ${pose}: outside the canvas ${differ.outside} pixels of the two pictures differ, by ${differ.most} of 255 at the most`);
    }
    check(errors.length === 0, `c  ${tag}: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }
}

// --- d: her line under her cursor, and no carry ---------------------------------------------------------------

/**
 * Put between the page and the browser before any script of the page runs: the page's frame callbacks are
 * given to it on every `pattern`-th frame the browser makes (1: every frame; 2: every second, which is what a
 * screen of thirty frames a second shows), and what is read is read on those frames, after the page's own
 * callbacks.
 */
function frames(pattern) {
  const real = window.requestAnimationFrame.bind(window);
  let waiting = new Map();
  let ids = 0;
  let turn = 0;
  let left = pattern[0];
  window.requestAnimationFrame = (fn) => {
    ids += 1;
    waiting.set(ids, fn);
    return ids;
  };
  window.cancelAnimationFrame = (id) => {
    waiting.delete(id);
  };
  const frame = (now) => {
    real(frame);
    left -= 1;
    if (left > 0) return;
    turn += 1;
    left = pattern[turn % pattern.length];
    const run = waiting;
    waiting = new Map();
    for (const fn of run.values()) {
      try {
        fn(now);
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
    if (window.__read) window.__read();
  };
  real(frame);
}

/**
 * The reader, in the page: at each frame it is run, her cursor (its state, where it is set and with what
 * glide, and where the browser draws it then), every thing of hers in ink on the board (how much of it is
 * drawn and where that ink ends, as the browser measures the path it draws; a word: its letters written), and
 * the board's own view, all in the surface's own pixels.
 */
function reader(native) {
  const surface = document.getElementById("surface");
  const cursor = surface.querySelector(".desk-cursor");
  const stage = document.getElementById("stage");
  const within = (el) => {
    let [x, y] = [0, 0];
    for (let at = el; at && at !== surface; at = at.offsetParent) {
      x += at.offsetLeft;
      y += at.offsetTop;
    }
    return { x, y };
  };
  window.__rows = [];
  window.__on = false;
  window.__read = () => {
    if (!window.__on) return;
    const drawn = new DOMMatrixReadOnly(getComputedStyle(cursor).transform);
    const row = { t: performance.now(), state: cursor.dataset.state, glide: parseFloat(cursor.style.getPropertyValue("--desk-glide") || "0"), tip: [drawn.m41, drawn.m42], pose: `${stage.dataset.pose}${stage.dataset.moving === "true" ? "~" : ""}`, ink: [] };
    const root = surface.querySelector(".board-root");
    const world = root && root.querySelector(".board-world");
    if (world) {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(world).transform);
      const at = within(root);
      // Where the board's own corner is drawn, and how large a board unit: a place of the board is drawn at origin + place * scale.
      row.board = [at.x + matrix.e, at.y + matrix.f, matrix.a];
      for (const node of root.querySelectorAll('.board-ink [data-by="persona"]')) {
        const hidden = node.hasAttribute("data-hidden");
        if (node.tagName.toLowerCase() === "text") {
          const letters = node.textContent ?? "";
          const inked = hidden ? 0 : letters.trimEnd().length;
          const long = inked ? node.getSubStringLength(0, inked) : 0;
          row.ink.push({ id: node.getAttribute("data-id"), share: hidden ? 0 : letters.length, long, end: [Number(node.getAttribute("x")) + long, Number(node.getAttribute("y"))] });
        } else {
          const off = node.style.strokeDashoffset;
          const share = hidden ? 0 : off === "" ? 1 : 1 - Number(off);
          const whole = node.getTotalLength();
          const point = node.getPointAtLength(share * whole);
          row.ink.push({ id: node.getAttribute("data-id"), share, long: share * whole, end: [point.x, point.y] });
        }
      }
    }
    window.__rows.push(row);
  };
  if (native) {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => window.__read();
    const frame = () => {
      requestAnimationFrame(frame);
      channel.port2.postMessage(0);
    };
    requestAnimationFrame(frame);
  }
}

/**
 * What the frames say of the things of hers in ink that were to be seen drawn: how far her tip was from the
 * ink's end, whether any ink came ahead of her, and every carry.
 */
function ridden(rows, things) {
  const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const most = (list) => (list.length ? Math.max(...list) : 0);
  /** Where a place of the board is drawn in a frame, in the surface's pixels. */
  const drawnAt = (row, place) => [row.board[0] + place[0] * row.board[2], row.board[1] + place[1] * row.board[2]];
  /** Where her tip is over the board in a frame, in board units. */
  const over = (row) => (row.board ? [(row.tip[0] - row.board[0]) / row.board[2], (row.tip[1] - row.board[1]) / row.board[2]] : row.tip);
  const inkOf = (row, id) => row.ink.find((each) => each.id === id) ?? null;
  /** The thing of hers in ink whose end her tip is on in a frame (within 4 px), nearest first. */
  const rides = (row) => {
    if (!row.board) return null;
    let best = null;
    for (const each of row.ink) {
      const off = apart(row.tip, drawnAt(row, each.end));
      if (off <= 4 && (!best || off < best.off)) best = { id: each.id, off };
    }
    return best;
  };
  const told = { drawn: 0, frames: 0, grew: 0, over4: 0, ahead4: 0, worst: 0, worstAhead: 0, carries: [], ways: [] };
  for (const id of things) {
    const mine = rows.map((row) => ({ row, ink: inkOf(row, id) })).filter((each) => each.ink);
    const whole = most(mine.map((each) => each.ink.share));
    const first = mine.findIndex((each) => each.ink.long > 0);
    const last = mine.findIndex((each) => each.ink.share >= whole && whole > 0);
    if (first < 0 || last < first) continue;
    told.drawn += 1;
    const span = mine.slice(first, last + 1);
    const offs = span.map((each) => apart(each.row.tip, drawnAt(each.row, each.ink.end)));
    const grew = span.filter((each, n) => n === 0 || each.ink.long > span[n - 1].ink.long + 0.01).map((each) => apart(each.row.tip, drawnAt(each.row, each.ink.end)));
    told.frames += span.length;
    told.grew += grew.length;
    told.over4 += offs.filter((off) => off > 4).length;
    told.ahead4 += grew.filter((off) => off > 4).length;
    told.worst = Math.max(told.worst, most(offs));
    told.worstAhead = Math.max(told.worstAhead, most(grew));
  }
  // A carry: her cursor rides a line before a frame and after it, and in it moved 12 px or more over the board
  // while her ink changed by less than half of that way.
  let rode = null;
  for (let n = 1; n < rows.length; n += 1) {
    const [was, now] = [rows[n - 1], rows[n]];
    const [before, after] = [rides(was), rides(now)];
    const scale = now.board ? now.board[2] : 1;
    const move = apart(over(was), over(now)) * scale;
    let changed = 0;
    for (const each of now.ink) changed += Math.abs(each.long - (inkOf(was, each.id)?.long ?? 0)) * scale;
    if (before && after && move >= 12 && changed < move / 2) told.carries.push({ ms: Math.round(now.t - was.t), from: before.id, to: after.id, px: Math.round(move) });
    if (before) rode = { n, id: before.id };
    if (after && rode && rode.id !== after.id && !before) told.ways.push(n - rode.n);
    if (after && before && before.id !== after.id) told.ways.push(0);
  }
  const gaps = rows.slice(1).map((row, n) => row.t - rows[n].t).sort((a, b) => a - b);
  told.every = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  return told;
}

/** One line for each thing held of a run's frames. */
function heldOf(told, things, words) {
  const what = things.length === 2 && things[1] === "when" ? "her ring and her word" : `her ${things.length} rings`;
  check(told.drawn === things.length, `d  ${words}: ${what} were seen being drawn, each from its first ink to its last (${told.drawn} of ${things.length}; ${told.frames} frames about ${round(told.every, 1)} ms apart, her ink grown in ${told.grew} of them)`);
  check(told.over4 === 0, `d  ${words}: her tip is within 4 px of the ink's end in every one of those frames: ${round(told.worst)} px at the most`);
  check(told.ahead4 === 0, `d  ${words}: her line is never ahead of her cursor: in every frame in which her ink grew its new end is at her tip, ${round(told.worstAhead)} px at the most`);
  check(told.carries.length === 0, `d  ${words}: no carry (${told.carries.length} frames with her cursor on a line before and after in which it moved 12 px or more over the board while her ink changed by less than half of that${told.carries.length ? `: the first ${JSON.stringify(told.carries[0])}` : ""})${told.ways.length ? `; from one line of hers to the next ${Math.min(...told.ways)} to ${Math.max(...told.ways)} frames were shown on the way` : ""}`);
}

async function herLine(browser) {
  const [size, density] = WINDOWS[0];
  // The pen demo on the build itself, from the picker: her ring and her word.
  for (const [name, pattern] of [["every frame the browser makes", [1]], ["every second frame (a screen of thirty a second)", [2]]]) {
    const { context, page, errors } = await open(browser, size, density, { init: [frames, pattern] });
    await page.evaluate(reader, false);
    await page.selectOption("#source", "pen");
    await page.click("#toggle");
    await page.mouse.move(2, 2);
    // Read from the moment the Board is in front: her flow, her ring and her word are all after it.
    await page.waitForFunction(() => document.querySelector('#instruments [role="tab"][aria-selected="true"]')?.textContent === "Board", null, { timeout: 90_000, polling: 50 });
    await page.evaluate(() => (window.__on = true));
    await page.waitForFunction(() => document.getElementById("captions").textContent.endsWith("by Friday beside your line.") && !document.getElementById("persona").hasAttribute("data-speaking"), null, { timeout: 90_000, polling: 50 });
    await page.waitForTimeout(600);
    const rows = await page.evaluate(() => window.__rows);
    heldOf(ridden(rows, ["ring1", "when"]), ["ring1", "when"], `the pen demo, ${name}`);
    check(errors.length === 0, `d  the pen demo, ${name}: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }
  if (!values.hooked) {
    notRun("d  two rings in one paced step, a ring with the person moving the board's view as it ends, a ring the person draws into: no --hooked build was given (the app's own page has no way to her tools without a call)");
    return;
  }
  const hooked = resolve(values.hooked);
  /** A page of the hooked build with the Board in front, the reader on, and her calls made as a live call's are. */
  const withDesk = async (pattern) => {
    const opened = await open(browser, size, density, { init: [frames, pattern], build: hooked });
    const { page } = opened;
    await page.waitForFunction(() => Boolean(window.__probe && window.__probe.desk));
    await page.evaluate(reader, false);
    await page.evaluate(() => window.__probe.desk.show("board"));
    await page.waitForSelector(".board-root");
    await page.waitForTimeout(400);
    await page.evaluate(() => (window.__on = true));
    const call = (id, task, name, args, more = {}) => page.evaluate(([i, t, n, a, m]) => window.__probe.desk.call({ id: i, task: t, name: n, arguments: a, ...m }).then((answer) => `${answer.isError ? "REFUSED " : ""}${answer.output.split("\n")[0]}`), [id, task, name, args, more]);
    const idle = () => page.waitForFunction(() => document.getElementById("work").dataset.state === "idle", null, { timeout: 60_000, polling: 50 });
    /** Three steps laid out as a flow, her task for it handed off and ended. */
    const flow = async () => {
      await page.evaluate(() => window.__probe.desk.handed("flow"));
      await call("f1", "flow", "board_arrange", { group: "steps", layout: "flow", kind: "rect", at: "center", items: ["Book the venue", "Send the agenda", "Trim travel"] });
      await page.waitForTimeout(300);
      await idle();
      await page.evaluate(() => window.__probe.desk.finish("flow"));
      await page.waitForTimeout(800);
    };
    const whole = (id) => page.waitForFunction((name) => { const el = document.querySelector(`.board-ink [data-id="${name}"]`); return el && el.style.strokeDashoffset === "" && !el.hasAttribute("data-hidden"); }, id, { timeout: 20_000, polling: 30 });
    return { ...opened, call, idle, flow, whole };
  };

  // Two rings in one paced step.
  for (const [name, pattern] of [["every frame", [1]], ["every second frame", [2]]]) {
    const { context, page, errors, flow, idle } = await withDesk(pattern);
    await flow();
    const answers = await page.evaluate(() => {
      const desk = window.__probe.desk;
      desk.handed("rings");
      return Promise.all([1, 2].map((k) => desk.call({ id: `p${k}`, task: "rings", name: "board_put", arguments: { id: `r${k}`, kind: "ring", to: `steps-${k}` }, paced: true, step: 1 }).then((answer) => `${answer.isError ? "REFUSED " : ""}${answer.output.split("\n")[0]}`)));
    });
    await page.evaluate(() => window.__probe.desk.finish("rings"));
    await idle();
    await page.waitForTimeout(600);
    check(answers.every((answer) => !answer.startsWith("REFUSED")), `d  on the hooked page, two rings asked for as one paced step, ${name}: both made (${answers.join(" | ")})`);
    heldOf(ridden(await page.evaluate(() => window.__rows), ["r1", "r2"]), ["r1", "r2"], `on the hooked page, two rings in one paced step, ${name}`);
    check(errors.length === 0, `d  on the hooked page, two rings in one paced step, ${name}: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }

  // A ring, with the person moving the board's view as it ends: the wheel over the board while the ring's last part is drawn.
  {
    const { context, page, errors, flow, idle, call } = await withDesk([1]);
    await flow();
    await page.evaluate(() => window.__probe.desk.handed("ring"));
    const made = call("r1", "ring", "board_put", { id: "ring1", kind: "ring", to: "steps-2" });
    await page.waitForFunction(() => { const el = document.querySelector('.board-ink [data-id="ring1"]'); return el && !el.hasAttribute("data-hidden") && el.style.strokeDashoffset !== "" && Number(el.style.strokeDashoffset) < 0.3; }, null, { timeout: 20_000, polling: "raf" });
    const hit = await page.evaluate((board) => { const box = document.querySelector(`${board} .board-hit`).getBoundingClientRect(); return [box.left + box.width * 0.3, box.top + box.height * 0.8]; }, BOARD);
    await page.mouse.move(hit[0], hit[1]);
    for (let n = 0; n < 8; n += 1) {
      await page.mouse.wheel(0, 30);
      await page.waitForTimeout(30);
    }
    const said = await made;
    await page.evaluate(() => window.__probe.desk.finish("ring"));
    await idle();
    await page.waitForTimeout(600);
    const rows = await page.evaluate(() => window.__rows);
    const views = new Set(rows.filter((row) => row.board).map((row) => row.board.map((n) => Math.round(n * 10) / 10).join(",")));
    check(views.size > 1 && !said.startsWith("REFUSED"), `d  on the hooked page, a ring with the person moving the board's view as it ends: the ring was made ("${said}") and the board's view stood at ${views.size} places while it was read`);
    heldOf(ridden(rows, ["ring1"]), ["ring1"], "on the hooked page, a ring with the board's view moved under it as it ends");
    check(errors.length === 0, `d  on the hooked page, a ring with the board's view moved: no error on the page (${errors.join(" | ") || "none"})`);
    await context.close();
  }

  // Written down, not held: a ring the person draws into with the board's own pen.
  {
    const { context, page, flow, idle, call } = await withDesk([1]);
    await flow();
    await page.evaluate(() => window.__probe.desk.handed("ring"));
    await page.click(`${BOARD} .board-tool-pen`);
    const made = call("r1", "ring", "board_put", { id: "ring1", kind: "ring", to: "steps-2" });
    await page.waitForFunction(() => { const el = document.querySelector('.board-ink [data-id="ring1"]'); return el && !el.hasAttribute("data-hidden") && el.style.strokeDashoffset !== "" && Number(el.style.strokeDashoffset) < 0.6; }, null, { timeout: 20_000, polling: "raf" });
    const hit = await page.evaluate((board) => { const box = document.querySelector(`${board} .board-hit`).getBoundingClientRect(); return [box.left + box.width * 0.2, box.top + box.height * 0.85]; }, BOARD);
    const before = await page.evaluate(() => {
      // When the person's stroke lifts: that is when the board has their line, and the desk a change by hand.
      window.__lift = null;
      document.addEventListener("pointerup", () => (window.__lift ??= performance.now()), true);
      return { t: performance.now(), off: document.querySelector('.board-ink [data-id="ring1"]').style.strokeDashoffset };
    });
    await stroke(page, [hit, [hit[0] + 120, hit[1] + 10]], 12);
    const lift = await page.evaluate(() => window.__lift);
    const said = await made;
    await page.evaluate(() => window.__probe.desk.finish("ring"));
    await idle().catch(() => {});
    await page.waitForTimeout(600);
    const rows = await page.evaluate(() => window.__rows);
    const wholeAt = rows.find((row) => row.t > before.t && row.ink.some((each) => each.id === "ring1" && each.share >= 1));
    const atLift = [...rows].reverse().find((row) => row.t <= lift)?.ink.find((each) => each.id === "ring1")?.share ?? null;
    const told = ridden(rows, ["ring1"]);
    seen(`d  on the hooked page, a ring the person draws into with the board's own pen: her ring was ${round(1 - Number(before.off), 2)} drawn when the person's stroke began and ${atLift === null ? "?" : round(atLift, 2)} drawn in the last frame before it lifted, ${Math.round(lift - before.t)} ms on; the first frame that shows it whole is ${wholeAt ? `${Math.round(wholeAt.t - lift)} ms after the lift` : "never"}; her tool answered "${said}"; her tip ${round(told.worst)} px from the ink's end at the most from its first ink to its last (${told.over4} frames over 4 px), ${told.carries.length} carries; the board then holds ${(await boardNow(page)).ink.join(", ")}`);
    await context.close();
  }
}

// --- e: the other engine ----------------------------------------------------------------------------------------

/** The pen's blue as a film has it: coarser than the page's, so told by its balance and not by its number. */
const isInk = ([r, g, b]) => b > 170 && r < 120 && b - r > 100;

async function otherEngine(chrome) {
  const [size] = WINDOWS[0];
  const wk = await launch("webkit");
  try {
    // The dots of (a), by the browser's own boxes; in a picture too with the stage flat, where this engine's picture is the page.
    {
      const { context, page, errors, run } = await open(wk, size, 2, { clock: true });
      await page.click("#pen-toggle");
      for (const pose of ["flat", "depth"]) {
        await hold(page, pose, run);
        const places = thirteen(await boxes(page), size);
        for (const [x, y] of places) {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.up();
        }
        await run(32);
        const got = await dotsAt(page, 2, places, `e-webkit-${pose}`);
        seen(`e  WebKit ${size.width}x${size.height}@2 ${pose}: 13 dots by the browser's own pointer: ${got.paths} lines in the pen's layer, each within ${round(got.worstBox, 3)} px of where the pointer was by the browser's own boxes${pose === "flat" ? `; in a picture ${got.dots} dots, each one's middle within ${round(got.worst)} px` : " (its picture of the turned stage draws it flat, and is no evidence)"}`);
        check(got.paths === 13 && got.worstBox <= 1, `e  WebKit ${pose}: every dot is where the pointer was, by the browser's own boxes (${got.paths} of 13, within ${round(got.worstBox, 3)} px)`);
        await run(GONE_MS + 200);
      }
      check(errors.length === 0, `e  WebKit: no error on the page (${errors.join(" | ") || "none"})`);
      await context.close();
    }
    // Filmed: ink standing over her panel, the canvas and the floor while the stage turns to depth and back.
    const { context, page, run } = await open(wk, size, 1, { clock: true, film: OUT });
    await page.evaluate(() => {
      // Two squares, in the window's upper left and lower right corners, say which frames are of a turn: black
      // before and after it, a colour nothing of the page has during it. (The film may draw the page smaller
      // than the window: the squares also say how much.)
      for (const at of ["left:0;top:0", "right:0;bottom:0"]) {
        const flag = document.createElement("i");
        flag.className = "trial-flag";
        flag.style.cssText = `position:fixed;${at};inline-size:28px;block-size:28px;z-index:99;background:#000;transform:translateZ(0)`;
        document.body.append(flag);
      }
    });
    await page.click("#pen-toggle");
    const where = await boxes(page);
    const [her, canvas, dock] = [where.persona, where.canvas, where.dock];
    const over = Math.round(Math.min(her.bottom, canvas.bottom) - 90);
    const floor = Math.round(Math.max(her.bottom, canvas.bottom) + 34);
    // Bands of ink, each five strokes three pixels apart (a film's colour is coarser than one line of five pixels):
    // one across her panel, the seam and the canvas; and over the floor, to the left and to the right of the dock.
    const band = async (from, to, y) => {
      for (let n = -2; n <= 2; n += 1) await stroke(page, [[from, y + n * 3], [to, y + n * 3]], 24);
    };
    const places = { "over her panel": [(her.left + her.right) / 2, over], "over the canvas": [(canvas.left + canvas.right) / 2, over], "over the bare floor": [Math.max(18, her.left / 2), floor], "over the floor's mirror of her panel": [her.left + her.width * 0.45, floor], "over the floor's mirror of the canvas": [canvas.right - 90, floor] };
    const flag = (colour) => page.evaluate((to) => document.querySelectorAll(".trial-flag").forEach((el) => (el.style.background = to)), colour);
    let steps = 0;
    const standing = [];
    for (const to of ["depth", "flat"]) {
      // The ink, drawn anew for each turn: a mark stands 1.7 s of the page's clock, and a turn takes about one.
      await band(her.left + 30, canvas.right - 30, over);
      if (floor > dock.top - 12) {
        await band(16, dock.left - 14, floor);
        await band(dock.right + 14, canvas.right - 30, floor);
      } else await band(16, canvas.right - 30, floor);
      await page.mouse.move(4, size.height - 40);
      await run(32);
      await page.waitForTimeout(300);
      await flag("#f0f");
      await page.waitForTimeout(150);
      await page.click(`#pose button[data-pose="${to}"]`);
      for (let n = 0; n < 90; n += 1) {
        await run(16);
        steps += 1;
        // The film is the browser's own, on its own time: each step is left on screen long enough to be in it.
        await page.waitForTimeout(34);
        if (await page.evaluate((pose) => document.getElementById("stage").dataset.rest === pose && document.getElementById("stage").dataset.moving === "false", to)) break;
      }
      await page.waitForTimeout(150);
      standing.push(await layerNow(page));
      await flag("#000");
      await page.waitForTimeout(300);
      await run(GONE_MS + 200);
    }
    const video = page.video();
    await context.close();
    const film = join(OUT, "e-webkit-turn.webm");
    renameSync(await video.path(), film);

    // The film's frames, read in Chromium.
    const reading = await chrome.newContext({ viewport: size });
    await serve(reading, OUT);
    const player = await reading.newPage();
    await player.goto(`${ORIGIN}/none`).catch(() => {});
    await player.setContent("<!doctype html><title>film</title><body style='margin:0'></body>");
    const bytes = readFileSync(film).toString("base64");
    const read = await player.evaluate(
      async ({ data, spots, wide, tall }) => {
        const video = document.createElement("video");
        video.muted = true;
        video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "video/webm" }));
        const canvas = document.createElement("canvas");
        canvas.width = wide;
        canvas.height = tall;
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        /** The middle of a small patch: the film's colour is coarser than its light. */
        const patch = ([x, y]) => {
          const d = pen.getImageData(Math.round(x) - 1, Math.round(y) - 1, 3, 3).data;
          let [r, g, b] = [0, 0, 0];
          for (let i = 0; i < d.length; i += 4) {
            r += d[i];
            g += d[i + 1];
            b += d[i + 2];
          }
          return [Math.round(r / 9), Math.round(g / 9), Math.round(b / 9)];
        };
        const told = { frames: 0, turn: 0, colours: {}, keep: null, size: [0, 0], scale: 0 };
        const flagged = ([r, g, b]) => r > 170 && g < 100 && b > 170;
        await new Promise((resolve, reject) => {
          const onFrame = () => {
            pen.drawImage(video, 0, 0, wide, tall);
            told.frames += 1;
            if (!told.scale) {
              // How large the film draws the page: by where the lower right square's colour ends.
              const d = pen.getImageData(0, 0, wide, tall).data;
              let right = -1;
              for (let y = 0; y < tall; y += 2) for (let x = wide - 1; x > right; x -= 1) if (flagged([d[(y * wide + x) * 4], d[(y * wide + x) * 4 + 1], d[(y * wide + x) * 4 + 2]])) right = x;
              if (right > wide / 2) told.scale = (right + 1) / wide;
            }
            const k = told.scale || 1;
            if (told.scale && flagged(patch([14 * k, 14 * k]))) {
              told.turn += 1;
              for (const [name, at] of Object.entries(spots)) (told.colours[name] ??= []).push(patch([at[0] * k, at[1] * k]));
              if (told.turn === 12) told.keep = canvas.toDataURL("image/jpeg", 0.9);
            }
            if (!video.ended) video.requestVideoFrameCallback(onFrame);
          };
          video.requestVideoFrameCallback(onFrame);
          video.addEventListener("ended", () => setTimeout(resolve, 150));
          video.addEventListener("error", () => reject(new Error("the film could not be played")));
          video.play().catch(reject);
        });
        told.size = [video.videoWidth, video.videoHeight];
        return told;
      },
      { data: bytes, spots: places, wide: size.width, tall: size.height },
    );
    await reading.close();
    if (read.keep) writeFileSync(join(OUT, "e-webkit-turn-frame-12.jpg"), Buffer.from(read.keep.split(",")[1], "base64"));
    let lost = 0;
    const each = Object.entries(read.colours).map(([name, colours]) => {
      const not = colours.filter((colour) => !isInk(colour)).length;
      lost += not;
      return `${name} ${colours.length - not} of ${colours.length}`;
    });
    seen(`e  WebKit filmed at ${read.size.join(" by ")} (the page drawn at ${round(read.scale, 3)} of its size in the film), the stage turned to depth and then back on the page's clock in ${steps} steps of 16 ms, the ink drawn anew before each turn and standing through it (at each turn's end ${standing.map((each) => `${each.marks} mark, ${each.going} going`).join("; ")}): the film has ${read.frames} frames, ${read.turn} of them of the two turns`);
    check(read.turn >= 20 && lost === 0 && standing.every((each) => each.marks === 1 && each.going === 0), `e  WebKit, every frame of the two turns in the film: the ink's blue is read on the ink ${each.join(", ")} (frames in which a place was not ink: ${lost})`);
  } finally {
    await wk.close();
  }
}

// --- f: rings a hand draws --------------------------------------------------------------------------------------

/** The demos the rings are drawn after, and the words each one's last line ends with. */
const PLAYED = { budget: "travel is the biggest line.", page: "and the preview is live.", pen: "That's the last step: trim travel." };

/** Starts a demo by the dock's own controls and waits until its last line has been said. */
async function play(page, id) {
  if ((await page.getAttribute("#toggle", "data-state")) !== "idle") {
    await page.click("#toggle");
    // For half a second after a call ends its button takes no press: one made then was aimed at "End".
    await page.waitForTimeout(800);
  }
  await page.selectOption("#source", id);
  await page.click("#toggle");
  await page.mouse.move(2, 2);
  await page.waitForFunction((end) => document.getElementById("captions").textContent.endsWith(end) && !document.getElementById("persona").hasAttribute("data-speaking"), PLAYED[id], { timeout: 240_000, polling: 100 });
  await page.waitForFunction(() => document.querySelectorAll("#pen-ink *").length === 0, null, { timeout: 10_000, polling: 50 });
  await page.waitForTimeout(1500);
}

/** She is not speaking, and has not been for a moment. */
async function silent(page) {
  await page.waitForFunction(() => !document.getElementById("persona").hasAttribute("data-speaking"), null, { timeout: 60_000, polling: 50 });
  await page.waitForTimeout(500);
}

/** The box the browser draws round the things asked for, in the window: cells of the sheet, lines of the file in front, or what a selector finds. */
const drawnRound = (page, [kind, a, b]) =>
  page.evaluate(
    ([how, one, other]) => {
      const round = (list) => {
        const boxes = list.filter((box) => box.width > 0 && box.height > 0);
        if (!boxes.length) return null;
        const [left, top, right, bottom] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top)), Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom))];
        return { left, top, right, bottom, width: right - left, height: bottom - top };
      };
      const textOf = (el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      };
      /** A cell of the sheet's grid by its name: the grid's first row and first column are its letters and numbers. */
      const cell = (name) => document.querySelector(".sheet-scroll table").rows[Number(name.slice(1))].cells[name.charCodeAt(0) - 64].getBoundingClientRect();
      if (how === "cells") return round([cell(one), cell(other ?? one)]);
      if (how === "lines") return round([...document.querySelector("#desk-panel-code .code-ink").children].slice(one - 1, other).map((row) => textOf(row)));
      return round([...document.querySelectorAll(one)].map((el) => el.getBoundingClientRect()));
    },
    [kind, a, b],
  );

/**
 * A ring's box on the canvas's surface, and what drawing it in would leave of it. The ring's points of the
 * window are placed on the surface through the surface's plane as it is drawn now (its four corners asked of
 * the browser: the closed form for a flat thing seen through a camera, which is what the desk's own plane is),
 * and so are the middles of the thing's own parts and of the parts beside it (cells of the sheet, lines of
 * the file). The desk first reads a ring by its box drawn in on every side by the lesser of 12 px and 15
 * hundredths of its shorter side, and a view answers the parts whose middles lie in that box (a ring that then
 * stands well off them at an end and hardly off them above and below is read as the part it stands evenly off:
 * that is not reckoned here). Answered here: the box, what the rule first draws it in by, and the least and the
 * most it could be drawn in by and hold the thing's own middles and no other.
 */
const reckoned = (page, ring, [kind, a, b]) =>
  page.evaluate(
    ([points, how, one, other]) => {
      const surface = document.getElementById("surface");
      const lead = document.createElement("i");
      lead.style.cssText = "position:absolute;inline-size:0;block-size:0;pointer-events:none";
      surface.append(lead);
      const corner = (x, y) => {
        lead.style.left = `${x}px`;
        lead.style.top = `${y}px`;
        const box = lead.getBoundingClientRect();
        return [box.left, box.top];
      };
      const [w, h] = [surface.clientWidth, surface.clientHeight];
      const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = [corner(0, 0), corner(w, 0), corner(0, h), corner(w, h)];
      lead.remove();
      const [dx1, dx2, sx, dy1, dy2, sy] = [x1 - x3, x2 - x3, x0 - x1 + x3 - x2, y1 - y3, y2 - y3, y0 - y1 + y3 - y2];
      const det = dx1 * dy2 - dx2 * dy1;
      const [g, i] = [(sx * dy2 - dx2 * sy) / det, (dx1 * sy - sx * dy1) / det];
      const [A, B, C, D, E, F] = [x1 - x0 + g * x1, x2 - x0 + i * x2, x0, y1 - y0 + g * y1, y2 - y0 + i * y2, y0];
      /** A point of the window as a place of the surface. */
      const at = ([x, y]) => {
        const q = (D * i - E * g) * x + (B * g - A * i) * y + (A * E - B * D);
        return [(w * ((E - F * i) * x + (C * i - B) * y + (B * F - C * E))) / q, (h * ((F * g - D) * x + (A - C * g) * y + (C * D - A * F))) / q];
      };
      const middle = (el) => {
        const box = el.getBoundingClientRect();
        return at([box.left + box.width / 2, box.top + box.height / 2]);
      };
      const placed = points.map(at);
      const box = [Math.min(...placed.map((p) => p[0])), Math.min(...placed.map((p) => p[1])), Math.max(...placed.map((p) => p[0])), Math.max(...placed.map((p) => p[1]))];
      const own = [];
      const others = [];
      if (how === "cells") {
        const name = (text) => [text.charCodeAt(0) - 64, Number(text.slice(1))];
        const [[c1, r1], [c2, r2]] = [name(one), name(other ?? one)];
        const rows = document.querySelector(".sheet-scroll table").rows;
        for (let r = 1; r < Math.min(rows.length, 14); r += 1) for (let c = 1; c < Math.min(rows[r].cells.length, 9); c += 1) (c >= c1 && c <= c2 && r >= r1 && r <= r2 ? own : others).push(middle(rows[r].cells[c]));
      } else {
        // A line of a file is told by its height alone: its middle is taken under the ring's own middle.
        const across = (box[0] + box[2]) / 2;
        [...document.querySelector("#desk-panel-code .code-ink").children].forEach((row, n) => (n + 1 >= one && n + 1 <= other ? own : others).push([across, middle(row)[1]]));
      }
      const short = Math.min(box[2] - box[0], box[3] - box[1]);
      const right = (by) => {
        const holds = ([x, y]) => x >= box[0] + by && x <= box[2] - by && y >= box[1] + by && y <= box[3] - by;
        return own.every(holds) && !others.some(holds);
      };
      let [least, most] = [null, null];
      for (let by = 0; by <= short / 2; by += 0.25) {
        if (!right(by)) continue;
        least ??= by;
        most = by;
      }
      return { wide: box[2] - box[0], tall: box[3] - box[1], short, rule: Math.min(12, 0.15 * short), least, most };
    },
    [ring, kind, a, b],
  );

async function ringsByHand(browser) {
  const [size, density] = WINDOWS[0];
  const { context, page, errors, refused } = await open(browser, size, density);
  const row = () => page.evaluate(() => (document.getElementById("heard").hidden ? null : document.getElementById("heard-words").textContent));
  /**
   * @param {string} demo the demo after which the things stand on the canvas
   * @param {{name: string, find: unknown[], held: RegExp}[]} things each with how it is found and what the row must begin with
   */
  const after = async (demo, things) => {
    await play(page, demo);
    const file = demo === "page" ? await page.evaluate(() => document.querySelector("#desk-panel-code .code-title").textContent) : "";
    for (const pose of ["flat", "depth"]) {
      await hold(page, pose);
      if ((await page.getAttribute("#room", "data-pen")) !== "up") await page.click("#pen-toggle");
      // One thing after another at each distance, so that no ring follows a ring round the same thing.
      for (const pad of [10, 20, 40]) {
        for (const thing of things) {
          const box = await drawnRound(page, thing.find);
          if (!box) {
            check(false, `f  ${pose}: ${thing.name}: it is drawn, to be ringed`);
            continue;
          }
          await silent(page);
          const ring = around(box, pad).map(([x, y]) => [Math.round(x), Math.round(y)]);
          const reckon = thing.find[0] === "all" ? null : await reckoned(page, ring, thing.find);
          await stroke(page, ring, 6);
          // A mark settles 0.7 s after its lift, and the row is written with what it was read as.
          await page.waitForTimeout(1000);
          const read = await row();
          const wanted = new RegExp(thing.held.source.replace("FILE", file.replace(/[.]/g, "[.]")));
          const words = `f  ${pose}: a ring ${pad} px outside ${thing.name} (drawn ${Math.round(box.width)} by ${Math.round(box.height)} px): the row reads "${read}"`;
          if (pad === 40) seen(`${words}${wanted.test(read ?? "") ? "" : " (not the thing alone)"}`);
          else check(wanted.test(read ?? ""), words);
          // The numbers behind it: the ring's box on the surface, what the rule draws it in by, and what would read the thing alone.
          if (reckon) {
            const alone = reckon.least === null ? "drawn in by nothing would it hold the thing's middles and no other" : `it holds the thing's middles and no other drawn in by ${round(reckon.least)} to ${round(reckon.most)} px (${round(reckon.least / reckon.short, 3)} to ${round(reckon.most / reckon.short, 3)} of its shorter side)`;
            const within = reckon.least !== null && reckon.rule >= reckon.least && reckon.rule <= reckon.most;
            seen(`f      its box on the surface is ${round(reckon.wide, 1)} by ${round(reckon.tall, 1)} px; the rule draws it in by ${round(reckon.rule)} px (${reckon.rule < 12 ? "15 hundredths of its shorter side" : "its 12 px"}); ${alone}: the rule's is ${within ? "within that" : "outside that"}${within === wanted.test(read ?? "") ? "" : within ? " (the reckoning and the reading do not agree)" : " (by its box alone it holds more: it is read as the thing by how evenly the ring stands off it)"}`);
          }
          if (pad === 20 && thing === things[0]) keep(`f-${demo}-${pose}-20px`, await page.screenshot({ type: "png" }));
        }
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(GONE_MS);
    }
    await hold(page, "flat");
  };
  await after("budget", [
    { name: "the cell D3", find: ["cells", "D3"], held: /^Marked D3: / },
    { name: "the row A4:E4", find: ["cells", "A4", "E4"], held: /^Marked A4:E4, 5 cells$/ },
    { name: "the column B2:B5", find: ["cells", "B2", "B5"], held: /^Marked B2:B5, 4 cells$/ },
    { name: "the block B2:D3", find: ["cells", "B2", "D3"], held: /^Marked B2:D3, 6 cells$/ },
  ]);
  await after("page", [
    { name: "lines 3 to 8 of the file", find: ["lines", 3, 8], held: /^Marked FILE, lines 3 to 8$/ },
    { name: "line 11 of the file", find: ["lines", 11, 11], held: /^Marked FILE, line 11$/ },
  ]);
  await after("pen", [
    { name: "the item steps-1", find: ["all", `${BOARD} .board-item[data-id="steps-1"]`], held: /^Marked shape: Book the venue$/ },
    { name: "the group steps", find: ["all", `${BOARD} .board-item[data-id^="steps-"]`], held: /^Marked group of 3 shapes$/ },
    { name: "the item steps-3", find: ["all", `${BOARD} .board-item[data-id="steps-3"]`], held: /^Marked shape: Trim travel$/ },
  ]);
  check(errors.length === 0 && refused.length === 0, `f  no error on the page and nothing asked of the network (${[...errors, ...refused].join(" | ").slice(0, 300) || "none"})`);
  await context.close();
}

const RUN = { a: underThePointer, b: goneToThePixel, c: boardInk, d: herLine, e: otherEngine, f: ringsByHand };
const browser = await launch("chromium");
try {
  for (const part of PARTS) {
    if (!RUN[part]) {
      console.error(`there is no part "${part}": there are ${Object.keys(RUN).join(", ")}`);
      failed += 1;
      continue;
    }
    console.log(`# ${part}`);
    await RUN[part](browser);
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} not ok of ${held} held` : `all ok: ${held} held; the pictures are in ${OUT}`);
process.exitCode = failed ? 1 : 0;
