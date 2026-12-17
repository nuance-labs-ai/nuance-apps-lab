/**
 * The board's looks for pen-shots.mjs (`node scripts/pen-shots.mjs board [ink|under|down|tools|undo]`): the
 * board's pen, eraser and strip in a real browser, on the built page read from disk. One line is printed for
 * each thing looked at, "ok" or "not ok", and the pictures are kept.
 *
 *   ink     the Board with the stage held in depth and then flat: the pen taken up in red, the browser's own
 *           pointer through seven known places; the ink is read in a picture at each, again six seconds later,
 *           and again after the Sheet has been in front.
 *   under   a line drawn by the browser's own pointer (straight runs, a corner, half a ring), flat and in depth,
 *           at 1600 by 900 and at 1280 by 800 with two device pixels to a pixel, on the empty board (drawn at 1)
 *           and beside a note (drawn at 1.1, the largest a framed board is drawn): how far the line as it is
 *           kept lies from where the board heard the pointer, and where the ink's middle is in a picture at
 *           known places.
 *   down    with no tool up the board is what it was: the same presses on this build and on a build before
 *           the strip (--before) leave the same view and the same note, also after the pen has been up and
 *           down again.
 *   tools   the strip itself: the pen, the eraser, Undo, Clear, the two pointers, and the vanishing pen, which
 *           hides it.
 *   undo    the strip's Undo while Mira works: the diagram demo, a line of the person's drawn before her first
 *           change to the board, Undo pressed once her work is the board's newest step: the line goes, her
 *           work stands, and the demo plays to its end.
 *
 * What these looks allow for: the turned canvas is shaded toward its far side (white is 241 of 255
 * there), so ink is read within 20 of its token; a note made by hand is named by chance, so its name is not
 * held between two builds; WebKit writes a transform back in other words than it was given (the computed
 * matrix is read); WebKit puts its pointer at whole pixels (every move is to a whole pixel). WebKit's picture
 * of the stage held in depth draws it flat and is no evidence: there the ink is read with the stage flat.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { at, far, read } from "./pen-pixels.mjs";
import { ORIGIN, serve } from "./pen-serve.mjs";

/** Set by board(): the build looked at, a build before the strip, where the pictures go, the engine. */
let BUILD = "";
let BEFORE = "";
let SHOTS = "";
const values = { engine: "chromium" };
const BOARD = "#desk-panel-board";

let failed = 0;
function check(ok, words) {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok" : "not ok"}  ${words}`);
}
const keep = (name, png) => writeFileSync(join(SHOTS, `board-${values.engine === "chromium" ? "" : `${values.engine}-`}${name}.png`), png);

/** The built page in a window of its own, read from disk. */
async function open(browser, build, size, density = 1) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: density });
  const refused = await serve(context, build);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector("#instruments button");
  return { context, page, errors, refused };
}

/** The Board in front, with the stage held in a pose and come to rest. */
async function toBoard(page, pose) {
  await page.click("#desk-tab-board");
  await page.click(`#pose button[data-pose="${pose}"]`);
  await page.waitForFunction((to) => document.getElementById("stage").dataset.rest === to, pose, { timeout: 10_000 });
  await page.waitForTimeout(150);
}

/** Where the board's own layer is drawn in the window: the box round it, which in depth is larger than its four-cornered shape. */
const layer = (page) =>
  page.evaluate((board) => {
    const box = document.querySelector(`${board} .board-hit`).getBoundingClientRect();
    return { x: box.left, y: box.top, w: box.width, h: box.height };
  }, BOARD);

/** A token of the page as red, green and blue. */
const token = (page, name) =>
  page.evaluate((property) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${property})`;
    document.getElementById("room").append(probe);
    const colour = getComputedStyle(probe).color.match(/[\d.]+/g).slice(0, 3).map(Number);
    probe.remove();
    return colour;
  }, name);

/** What the board holds and how it is drawn, read from the page. */
const state = (page) =>
  page.evaluate((board) => {
    const root = document.querySelector(`${board} .board-root`);
    // The camera as the browser has it: the world's own matrix (an engine may write the style back in other words).
    const matrix = new DOMMatrixReadOnly(getComputedStyle(root.querySelector(".board-world")).transform);
    return {
      tool: root.dataset.tool,
      name: root.querySelector(".board-svg").getAttribute("aria-label"),
      camera: { x: matrix.e, y: matrix.f, scale: matrix.a },
      ink: [...root.querySelectorAll(".board-ink [data-id]")].map((node) => node.getAttribute("data-id")),
      fresh: root.querySelectorAll(".board-ink [data-fresh]").length,
      items: [...root.querySelectorAll(".board-item")].filter((node) => !node.hasAttribute("data-out")).map((node) => node.getAttribute("transform")),
      says: root.querySelector(".board-says").hidden ? "" : root.querySelector(".board-says").textContent,
      front: document.querySelector('#instruments [aria-selected="true"]').id,
    };
  }, BOARD);

/**
 * One stroke of the browser's own pointer through places of the window, a few pixels a move, as a hand's goes.
 * Every move is to a whole pixel, where a mouse is: an engine that puts its pointer at whole pixels is then
 * asked for no place it cannot go to.
 */
async function stroke(page, places, step = 3) {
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

/** A sticky note made by hand in the middle of the board, with a word on it. */
async function note(page) {
  const box = await layer(page);
  await page.mouse.dblclick(box.x + box.w / 2, box.y + box.h / 2);
  await page.waitForSelector(`${BOARD} .board-editor`);
  await page.keyboard.type("A note");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
}

// --- ink: read in pictures, in depth -----------------------------------------------------------------------

async function ink(browser, pose) {
  const size = { width: 1600, height: 900 };
  const { context, page, errors, refused } = await open(browser, BUILD, size);
  await toBoard(page, pose);
  const red = await token(page, "--red");
  await page.click(`${BOARD} .board-swatch[data-color="red"]`);
  check((await state(page)).tool === "draw", `${pose}: an ink chosen takes the board's pen up (the tool is "${(await state(page)).tool}")`);
  const box = await layer(page);
  // Seven places of the window across the board as it is drawn turned: a zigzag, each place a corner of it.
  const places = Array.from({ length: 7 }, (_, n) => [Math.round(box.x + box.w * (0.14 + 0.11 * n)), Math.round(box.y + box.h * (n % 2 ? 0.66 : 0.36))]);
  const bare = read(await page.screenshot({ type: "png" }));
  await stroke(page, places);
  const drawn = await page.screenshot({ type: "png" });
  keep(`ink-${pose}`, drawn);
  // The turned panel is shaded toward its far side (its white is 241 of 255 there): the ink is read within 20 of its red.
  const reads = (picture) => places.filter(([x, y]) => far(at(picture, x, y), red) <= 20).length;
  const now = await state(page);
  check(now.ink.length === 1 && now.fresh === 0 && now.name === "Board: no items. Ink: 1 the user's.", `${pose}: one stroke through seven places is one line on the board ("${now.name}", ${now.ink.join(", ")})`);
  check(reads(bare) === 0 && reads(read(drawn)) === 7, `${pose}: the ink's red (${red.join(", ")}) is read in a picture at ${reads(read(drawn))} of 7 places the pointer went through (${places.map((place) => place.join(",")).join(" ")}; there it is ${places.map(([x, y]) => at(read(drawn), x, y).join("/")).join(" ")}), and at ${reads(bare)} of them before the stroke`);
  await page.waitForTimeout(6000);
  const later = await page.screenshot({ type: "png" });
  keep(`ink-${pose}-6s-later`, later);
  check(reads(read(later)) === 7, `${pose}: six seconds later it is read at ${reads(read(later))} of 7`);
  // Another instrument in front, and the Board come back to.
  await page.mouse.move(box.x + box.w / 2, box.y + box.h + 40);
  await page.click("#desk-tab-sheet");
  await page.waitForTimeout(400);
  const away = await page.screenshot({ type: "png" });
  keep(`ink-${pose}-sheet-in-front`, away);
  check((await state(page)).front === "desk-tab-sheet" && reads(read(away)) === 0, `${pose}: with the Sheet in front the ink is read at ${reads(read(away))} of 7 places`);
  await page.click("#desk-tab-board");
  await page.waitForTimeout(400);
  const back = await page.screenshot({ type: "png" });
  keep(`ink-${pose}-board-back`, back);
  check((await state(page)).front === "desk-tab-board" && reads(read(back)) === 7, `${pose}: after the Sheet has been in front it is read at ${reads(read(back))} of 7, and the board holds ${(await state(page)).ink.length} line`);
  check(errors.length === 0 && refused.length === 0, `no error on the page and nothing asked of the network (${[...errors, ...refused].join(" | ") || "none"})`);
  await context.close();
}

// --- under: the line and the pointer -------------------------------------------------------------------------

/** How solidly each pixel near a place is ink, from a picture before the line and one after; and the middle of that ink. */
function inkNear(before, after, colour, x, y, density, reach = 7) {
  let sum = 0;
  let sumX = 0;
  let sumY = 0;
  const solid = (px, py) => {
    const was = at(before, px, py);
    const is = at(after, px, py);
    const span = colour.map((channel, n) => channel - was[n]);
    const long = span.reduce((total, part) => total + part * part, 0);
    return long ? Math.min(1, Math.max(0, span.reduce((total, part, n) => total + part * (is[n] - was[n]), 0) / long)) : 0;
  };
  const [cx, cy, r] = [x * density, y * density, reach * density];
  for (let py = Math.floor(cy - r); py <= Math.ceil(cy + r); py += 1) {
    for (let px = Math.floor(cx - r); px <= Math.ceil(cx + r); px += 1) {
      if (Math.hypot(px - cx, py - cy) > r) continue;
      const part = solid(px, py);
      sum += part;
      sumX += part * px;
      sumY += part * py;
    }
  }
  return { here: solid(Math.round(cx), Math.round(cy)), off: sum > 0 ? Math.hypot(sumX / sum - cx, sumY / sum - cy) / density : Infinity };
}

async function under(browser, size, density, pose, withNote) {
  const { context, page, errors } = await open(browser, BUILD, size, density);
  const label = `${size.width} by ${size.height} at ${density}, ${pose}, ${withNote ? "beside a note" : "the empty board"}`;
  await page.click("#desk-tab-board");
  if (withNote) await note(page);
  await toBoard(page, pose);
  const red = await token(page, "--red");
  await page.click(`${BOARD} .board-swatch[data-color="red"]`);
  // Every place the board hears the pointer at, in the board's own layer's pixels.
  await page.evaluate((board) => {
    window.heard = [];
    const hit = document.querySelector(`${board} .board-hit`);
    for (const type of ["pointerdown", "pointermove", "pointerup"]) hit.addEventListener(type, (event) => event.buttons || type === "pointerup" ? window.heard.push([event.offsetX, event.offsetY]) : null, true);
  }, BOARD);
  const box = await layer(page);
  // A run to the right, a corner, a run down, half a ring, and a slant: in the upper left of the board's layer, clear of the note.
  const [x0, y0, unit] = [box.x + box.w * 0.1, box.y + box.h * 0.2, Math.min(box.w, box.h) * 0.11];
  const turn = Array.from({ length: 25 }, (_, n) => [x0 + unit * 2 + unit * 0.8 * Math.sin((n / 24) * Math.PI), y0 + unit * 1.8 - unit * 0.8 * Math.cos((n / 24) * Math.PI)]);
  // Known places away from the corners and the ends, each one the pointer is sent to by name, at a whole pixel:
  // the middle of each straight run, and three places round the half ring.
  const slant = [(turn[24][0] + x0 + unit * 0.4) / 2, (turn[24][1] + y0 + unit * 3.4) / 2];
  const places = [[x0, y0], [x0 + unit, y0], [x0 + unit * 2, y0], [x0 + unit * 2, y0 + unit * 0.5], [x0 + unit * 2, y0 + unit], ...turn, slant, [x0 + unit * 0.4, y0 + unit * 3.4]];
  const known = [[x0 + unit, y0], [x0 + unit * 2, y0 + unit * 0.5], turn[6], turn[12], turn[18], slant].map(([x, y]) => [Math.round(x), Math.round(y)]);
  const before = read(await page.screenshot({ type: "png" }));
  await stroke(page, places, 2.5);
  const shot = await page.screenshot({ type: "png" });
  const named = `under-${size.width}x${size.height}@${density}-${pose}${withNote ? "-note" : ""}`;
  keep(named, shot);
  const after = read(shot);
  // The line as the board keeps and draws it, a place every half unit of its length, through the board's camera
  // into the layer's own pixels; held against the places the board heard the pointer at, both ways.
  const kept = await page.evaluate((board) => {
    const root = document.querySelector(`${board} .board-root`);
    const line = root.querySelector(".board-ink [data-id]");
    const matrix = new DOMMatrixReadOnly(getComputedStyle(root.querySelector(".board-world")).transform);
    const found = [matrix.e, matrix.f, matrix.a];
    const long = line.getTotalLength();
    const along = [];
    for (let s = 0; s <= long; s += 0.5) {
      const point = line.getPointAtLength(s);
      along.push([found[0] + point.x * found[2], found[1] + point.y * found[2]]);
    }
    const toRun = (p, a, b) => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = dx * dx + dy * dy;
      const t = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    const toLine = (p, run) => run.slice(1).reduce((least, b, n) => Math.min(least, toRun(p, run[n], b)), Infinity);
    const heard = window.heard;
    return {
      scale: found[2],
      points: line.getAttribute("d").split(/[LC]/).length,
      heard: heard.length,
      pointerOff: Math.max(...heard.map((p) => toLine(p, along))),
      lineOff: Math.max(...along.map((p) => toLine(p, heard))),
      onBoard: heard.every((p) => (p[0] - found[0]) / found[2] >= 0 && (p[1] - found[1]) / found[2] >= 0 && (p[0] - found[0]) / found[2] <= 1600 && (p[1] - found[1]) / found[2] <= 1000),
      layer: [root.clientWidth, root.clientHeight],
    };
  }, BOARD);
  const worst = Math.max(kept.pointerOff, kept.lineOff);
  check(kept.onBoard && worst <= 2, `${label}: the board drawn at ${kept.scale.toFixed(2)} heard the pointer at ${kept.heard} places; the line as kept (${kept.points} points) lies at most ${kept.pointerOff.toFixed(2)} px from any of them, and no part of it more than ${kept.lineOff.toFixed(2)} px from the pointer's way (the layer's own pixels, ${kept.layer.join(" by ")})`);
  // In the picture: the ink is under each known place, and its middle is within two pixels of it.
  const seen = known.map(([x, y]) => inkNear(before, after, red, x, y, density));
  const picture = values.engine === "chromium" || pose === "flat";
  const words = `${label}: in the picture the ink is under ${seen.filter((each) => each.here >= 0.5).length} of ${known.length} known places, its middle ${seen.map((each) => each.off.toFixed(2)).join(", ")} px from them (the furthest ${Math.max(...seen.map((each) => each.off)).toFixed(2)})`;
  if (picture) check(seen.every((each) => each.here >= 0.5 && each.off <= 2), words);
  else console.log(`noted   ${words}: this engine's picture of the turned stage is no evidence`);
  check(errors.length === 0, `${label}: no error on the page (${errors.join(" | ") || "none"})`);
  await context.close();
}

// --- down: with no tool up the board is what it was -------------------------------------------------------------

/** The same presses on a build: a note made, the bare board dragged, the note dragged, and both again. What the board is after each. */
async function presses(browser, build, strip) {
  const { context, page, errors } = await open(browser, build, { width: 1280, height: 800 });
  await toBoard(page, "flat");
  const seen = [];
  const look = async (after) => {
    await page.waitForTimeout(450);
    const now = await state(page);
    // A note made by hand is named by chance: its name is left out of what the two builds are held to.
    seen.push({ after, camera: now.camera, items: now.items, name: now.name.replace(/note-[a-z]{6}/g, "note-(by chance)"), ink: now.ink.length });
  };
  await note(page);
  await look("a note made by a double press");
  const box = await layer(page);
  const corner = [box.x + 90, box.y + box.h - 90];
  const drag = async (from, by) => {
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    for (let k = 1; k <= 10; k += 1) await page.mouse.move(from[0] + (by[0] * k) / 10, from[1] + (by[1] * k) / 10);
    await page.mouse.up();
  };
  const middle = () => page.evaluate((board) => {
    const rect = document.querySelector(`${board} .board-item`).getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  }, BOARD);
  await drag(corner, [80, -40]);
  await look("a drag on empty board");
  await drag(await middle(), [-120, 60]);
  await look("a drag of the note");
  if (strip) {
    // The pen up, a line drawn and taken back, and the pen down again.
    await page.click(`${BOARD} .board-tool-pen`);
    await drag(corner, [60, -60]);
    const drew = await state(page);
    check(drew.tool === "draw" && drew.ink.length === 1, `with the pen up the same drag on empty board draws a line and leaves the view (${drew.ink.length} line, the view at ${drew.camera.x.toFixed(1)}, ${drew.camera.y.toFixed(1)})`);
    await page.click(`${BOARD} .board-tool-undo`);
    await page.click(`${BOARD} .board-tool-pen`);
    const down = await state(page);
    check(down.tool === "none" && down.ink.length === 0, `Undo takes the line back, and the pen's own button puts it down (the tool is "${down.tool}", ${down.ink.length} lines)`);
  }
  await drag(corner, [-50, 30]);
  await look("a second drag on empty board");
  await drag(await middle(), [70, -90]);
  await look("a second drag of the note");
  await context.close();
  return { seen, errors };
}

async function down(browser) {
  const now = await presses(browser, BUILD, true);
  const was = await presses(browser, BEFORE, false);
  for (const [n, step] of now.seen.entries()) {
    const old = was.seen[n];
    const same = JSON.stringify({ ...step, after: "" }) === JSON.stringify({ ...old, after: "" });
    check(same, `after ${step.after}: the view is at ${step.camera.x.toFixed(1)}, ${step.camera.y.toFixed(1)} drawn at ${step.camera.scale.toFixed(3)}, the note at "${step.items.join(" ")}", ${step.ink} lines, the board's name "${step.name}"; on the build before the strip ${same ? "the same to the letter" : `the view at ${old.camera.x.toFixed(1)}, ${old.camera.y.toFixed(1)} at ${old.camera.scale.toFixed(3)}, the note at "${old.items.join(" ")}"`}`);
  }
  const moved = (a, b) => [a.camera.x - b.camera.x, a.camera.y - b.camera.y];
  check(JSON.stringify(moved(now.seen[1], now.seen[0]).map(Math.round)) === "[80,-40]" && now.seen[1].items[0] === now.seen[0].items[0], `a drag on empty board moves the view by the drag (${moved(now.seen[1], now.seen[0]).map((n) => n.toFixed(1)).join(", ")}) and leaves the note`);
  check(now.seen[2].items[0] !== now.seen[1].items[0] && JSON.stringify(now.seen[2].camera) === JSON.stringify(now.seen[1].camera), `a drag of the note moves the note ("${now.seen[1].items[0]}" to "${now.seen[2].items[0]}") and leaves the view`);
  check(now.errors.length === 0 && was.errors.length === 0, `no error on either page (${[...now.errors, ...was.errors].join(" | ") || "none"})`);
}

// --- tools: the strip itself -----------------------------------------------------------------------------------

async function tools(browser) {
  const { context, page, errors, refused } = await open(browser, BUILD, { width: 1600, height: 900 });
  await toBoard(page, "flat");
  const strip = await page.evaluate((board) => {
    const el = document.querySelector(`${board} .board-tools`);
    const root = document.querySelector(`${board} .board-root`);
    return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, panel: root.clientWidth, names: [...el.querySelectorAll("button")].map((button) => button.textContent || button.getAttribute("aria-label")), role: el.getAttribute("role"), label: el.getAttribute("aria-label") };
  }, BOARD);
  check(strip.w <= 280 && strip.h <= 34 && strip.y === 12 && strip.x + strip.w === strip.panel - 12, `the strip stands at the panel's upper right, ${strip.w} by ${strip.h} px, 12 px from its top and its right edge (at ${strip.x}, ${strip.y} of ${strip.panel})`);
  check(strip.names.join(", ") === "Pen, Eraser, The page's ink, Red ink, Green ink, Gold ink, Undo, Clear" && strip.role === "toolbar", `it is a ${strip.role} named "${strip.label}": ${strip.names.join(", ")}`);
  check((await state(page)).tool === "none", "no tool is up at first");
  const cursor = () => page.evaluate((board) => getComputedStyle(document.querySelector(`${board} .board-hit`)).cursor.replace(/url\(".+?"\)/, "a picture"), BOARD);
  const first = await cursor();
  const box = await layer(page);
  const at3 = (fx, fy) => [box.x + box.w * fx, box.y + box.h * fy];
  // Two lines with the pen.
  await page.click(`${BOARD} .board-tool-pen`);
  const penCursor = await cursor();
  await stroke(page, [at3(0.2, 0.4), at3(0.6, 0.4)]);
  await stroke(page, [at3(0.2, 0.6), at3(0.6, 0.6)]);
  check((await state(page)).ink.join() === "ink-1,ink-2", `two strokes of the pen are two lines (${(await state(page)).ink.join(", ")})`);
  // The eraser across the first, and not the second.
  await page.click(`${BOARD} .board-tool-rub`);
  const rubCursor = await cursor();
  check(first === "default" && penCursor === "crosshair" && rubCursor === "a picture 15 15, cell", `the pointer over the board is ${first} with no tool up, a ${penCursor} with the pen up, and with the eraser up ${rubCursor}`);
  await page.mouse.move(...at3(0.4, 0.3));
  await page.mouse.down();
  await page.mouse.move(...at3(0.4, 0.4));
  const faint = await page.evaluate((board) => [...document.querySelectorAll(`${board} .board-ink [data-rubbed]`)].map((node) => [node.getAttribute("data-id"), getComputedStyle(node).opacity]), BOARD);
  await page.mouse.move(...at3(0.4, 0.45));
  await page.mouse.up();
  check(JSON.stringify(faint) === '[["ink-1","0.25"]]' && (await state(page)).ink.join() === "ink-2", `the eraser drawn across the first line draws it faint before the lift (${JSON.stringify(faint)}) and takes it at the lift, the second stands (${(await state(page)).ink.join(", ")})`);
  await page.click(`${BOARD} .board-tool-undo`);
  check((await state(page)).ink.join() === "ink-1,ink-2", `Undo brings the rubbed line back (${(await state(page)).ink.join(", ")})`);
  await page.click(`${BOARD} .board-tool-clear`);
  const cleared = await state(page);
  check(cleared.ink.length === 0 && cleared.name === "Board: empty.", `Clear takes all the ink ("${cleared.name}")`);
  check((await page.getAttribute(`${BOARD} .board-tool-clear`, "aria-disabled")) === "true", "and is not to be pressed while nothing is drawn");
  await page.click(`${BOARD} .board-tool-undo`);
  check((await state(page)).ink.join() === "ink-1,ink-2", `Undo brings what Clear took back (${(await state(page)).ink.join(", ")})`);
  await page.click(`${BOARD} .board-tool-undo`);
  await page.click(`${BOARD} .board-tool-undo`);
  await page.click(`${BOARD} .board-tool-undo`);
  await page.click(`${BOARD} .board-tool-undo`);
  const none = await state(page);
  check(none.ink.length <= 2 && none.says === "Nothing of yours to undo.", `pressed until nothing of theirs is left, Undo says "${none.says}" (${none.ink.length} lines)`);
  keep("tools-flat", await page.screenshot({ type: "png" }));
  // The vanishing pen up: the board's strip is not shown, and a drag over the board is the vanishing pen's.
  const lines = (await state(page)).ink.length;
  await page.click("#pen-toggle");
  const hidden = await page.evaluate((board) => getComputedStyle(document.querySelector(`${board} .board-tools`)).visibility, BOARD);
  await stroke(page, [at3(0.3, 0.7), at3(0.5, 0.75)]);
  const marked = await page.evaluate(() => document.getElementById("pen-ink").childElementCount);
  keep("tools-vanishing-pen-up", await page.screenshot({ type: "png" }));
  check(hidden === "hidden" && marked > 0 && (await state(page)).ink.length === lines, `with the vanishing pen up the strip is ${hidden}, and a drag over the board is the vanishing pen's mark and no line of the board's (${(await state(page)).ink.length} lines as before)`);
  await page.keyboard.press("Escape");
  const shown = await page.evaluate((board) => getComputedStyle(document.querySelector(`${board} .board-tools`)).visibility, BOARD);
  check(shown === "visible", `put away, the strip is ${shown} again`);
  check(errors.length === 0 && refused.length === 0, `no error on the page and nothing asked of the network (${[...errors, ...refused].join(" | ") || "none"})`);
  await context.close();
}

// --- undo: the strip's Undo while she works ----------------------------------------------------------------------

async function undo(browser) {
  const { context, page, errors, refused } = await open(browser, BUILD, { width: 1600, height: 900 });
  const items = () => page.evaluate((board) => [...document.querySelectorAll(`${board} .board-item`)].filter((node) => !node.hasAttribute("data-out")).length, BOARD);
  await page.selectOption("#source", "diagram");
  await page.click("#toggle");
  // The person brings the Board in front and draws a line on it before she has put anything there.
  await page.click("#desk-tab-board");
  await page.click(`${BOARD} .board-tool-pen`);
  const box = await layer(page);
  await stroke(page, [[box.x + box.w * 0.2, box.y + box.h * 0.85], [box.x + box.w * 0.45, box.y + box.h * 0.88]]);
  const drew = await state(page);
  check(drew.ink.join() === "ink-1" && (await items()) === 0, `before her work the person's line is the board's one thing (${drew.name})`);
  // Her first things land: her work is now the board's newest step, and her task is under way.
  await page.waitForFunction((board) => document.querySelectorAll(`${board} .board-item`).length >= 3, BOARD, { timeout: 90_000, polling: 100 });
  const had = await items();
  const working = await page.evaluate(() => document.getElementById("work").dataset.state);
  await page.click(`${BOARD} .board-tool-undo`);
  const after = await state(page);
  const left = await items();
  keep("undo-while-she-works", await page.screenshot({ type: "png" }));
  check(after.ink.length === 0 && left >= had && after.says === "", `Undo with her work the newest step (${had} items, her work "${working}"): the person's line is gone (${after.ink.length} lines), her work stands (${left} items), and nothing is said ("${after.says}")`);
  await page.click(`${BOARD} .board-tool-undo`);
  const again = await state(page);
  check(again.says === "Nothing of yours to undo." && (await items()) >= left, `pressed again, with no line of theirs left: "${again.says}", and her work stands (${await items()} items)`);
  // Her task was not ended by it: the demo plays on, and the board ends with all of the diagram.
  const whole = await page.waitForFunction((board) => [...document.querySelectorAll(`${board} .board-item`)].filter((node) => !node.hasAttribute("data-out")).length === 29, BOARD, { timeout: 120_000, polling: 200 }).then(() => true, () => false);
  await page.waitForFunction(() => document.getElementById("work").dataset.state !== "working", null, { timeout: 60_000 }).catch(() => {});
  const end = await state(page);
  keep("undo-demo-end", await page.screenshot({ type: "png" }));
  check(whole && end.ink.length === 0, `her task went on: the board ends with ${await items()} items and ${end.ink.length} lines ("${end.name}")`);
  check(errors.length === 0 && refused.length === 0, `no error on the page and nothing asked of the network (${[...errors, ...refused].join(" | ") || "none"})`);
  await context.close();
}

/**
 * @param {import("playwright").Browser} browser
 * @param {{which?: string, build: string, before?: string | null, out: string, engine: string}} how
 *   `which`: one look by its name; left out, all five. `before`: a build of the page from before the strip,
 *   for `down`; without one that look is not run, and says so
 * @returns {Promise<number>} how many lines were not ok
 */
export async function board(browser, how) {
  [BUILD, BEFORE, SHOTS] = [how.build, how.before ?? "", how.out];
  values.engine = how.engine;
  failed = 0;
  mkdirSync(SHOTS, { recursive: true });
  const looks = how.which ? [how.which] : ["tools", "ink", "under", "down", "undo"];
  for (const what of looks) {
    console.log(`# board ${what}`);
    if (what === "ink") {
      // An engine whose picture of the turned stage is drawn flat is looked at flat, and says so.
      if (values.engine === "chromium") await ink(browser, "depth");
      else console.log("noted   depth: this engine's picture of the turned stage is no evidence: the ink is read in pictures with the stage flat");
      await ink(browser, "flat");
    } else if (what === "under") {
      for (const [size, density] of [[{ width: 1600, height: 900 }, 1], [{ width: 1280, height: 800 }, 2]]) for (const pose of ["flat", "depth"]) for (const withNote of [false, true]) await under(browser, size, density, pose, withNote);
    } else if (what === "down") {
      if (BEFORE) await down(browser);
      else console.log("not run  down: the same presses on a build before the strip: no --before was given");
    } else if (what === "tools") await tools(browser);
    else if (what === "undo") await undo(browser);
    else {
      console.error(`the board has no look called "${what}": there are ink, under, down, tools and undo`);
      failed += 1;
    }
  }
  return failed;
}
