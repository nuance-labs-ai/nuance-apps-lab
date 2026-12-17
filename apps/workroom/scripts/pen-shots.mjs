/**
 * Looks at the vanishing pen in a real browser, on the built page read from disk: no server, no port, no key
 * and no call. One line is printed for each thing looked at, "ok" or "not ok", and the pictures are kept.
 *
 *   node scripts/pen-shots.mjs [--build ./public] [--out ./artifacts/workroom/pen] [--scheme light|dark]
 *       The paced demo, with the stage held in depth and then flat. The pen is taken up by its button, and
 *       the bar's Stage control and the dock's Start are pressed with it up. While her work runs the browser's
 *       own pointer draws across her panel, the seam and the canvas: the ink is read in a picture along the
 *       pointer's way, the floor's mirror image is looked at for any of it, her work is watched for a hold
 *       through four seconds of strokes, and the layer is looked at again when the ink should be gone. An
 *       instrument's tab is pressed with the pen up, where the press is a dot of ink, and with the pen away,
 *       where it is the tab's. The same strokes are then made with the pen away, where they are the person's
 *       hands on the canvas and hold her work: without that, the strokes with the pen up would show nothing.
 *
 *   node scripts/pen-shots.mjs bar [--before <a build of the page as it was before the pen>]
 *       The bar at the widths where its tools come closest to not fitting: they end inside the bar and clear
 *       of the page's name. The pen's button shows its words down to 831 pixels and its sign alone from 830
 *       down to 581, and is called "Vanishing pen" at each. At 580 pixels and under it is not shown: with
 *       --before, the bar's picture there is held, to the pixel, to the one the older build gives.
 *
 *   node scripts/pen-shots.mjs marks [--engine chromium|webkit] [--window 1600x900] [--density 1]
 *       What a mark is read as, and where the page shows it. Three demos are played to their ends, one after
 *       another on one page: the budget (a sheet), the deck (slides) and the sign-up page (code). After each,
 *       with the stage flat and then held in depth, the pen is taken up and the browser's own pointer marks
 *       what the page draws, found where the browser says it is drawn: a ring round a cell, a row and a block
 *       of the sheet, a line under a cell's figure (and, flat, one under the cell's own box), a mark over her
 *       panel, one over the floor and (in depth) one just over her panel's slanted head; a ring round a
 *       slide's title and its line under it; a ring round lines of a file, round one line, and in the
 *       middle of the preview, which is a page of its own under the pen's layer, and a line under a line of
 *       the console. For each: the
 *       ink lies round the thing, the row that shows what the page heard reads "Marked" and the thing, the
 *       demo's stand-in says what it is (and says nothing of a mark on no place), the stage keeps its pose,
 *       and the ink is gone afterwards. A picture is kept of each mark. WebKit, as Playwright builds it,
 *       draws the stage flat in a picture when it is held in depth: there its pictures of that pose show the
 *       ink beside the thing, and what holds is the browser's own boxes and what the page read. Then, on the
 *       sheet, while the stage turns: the bar's Stage control is pressed with the pen up and a dot is made a
 *       moment into the turn, six times; what the page reads each dot as is held to the cell the browser
 *       itself finds under the pointer at that lift.
 *
 *   node scripts/pen-shots.mjs board [ink|under|down|tools|undo] [--engine chromium|webkit] [--before <a build before the strip>]
 *       The board's own pen, eraser and strip (pen-shots-board.mjs says what each look holds): the ink read
 *       in pictures at the places the pointer went through, in depth and flat, six seconds later and after
 *       another instrument has been in front; how far a line as it is kept lies from the pointer's way; the
 *       board with no tool up against a build before the strip; the strip's tools; its Undo while she works.
 *       With no look named, all five.
 *
 *   node scripts/pen-shots.mjs demo [--engine chromium|webkit] [--window 1600x900] [--density 1]
 *       The pen demo, started from the picker and played to its end with nobody on the other end. For each of
 *       its three marks: the row that shows what the page heard, to the letter, as it stands when the mark has
 *       been read ("Marked C4: $9,300", "Marked A3:E3, 5 cells", "Marked shape: Trim travel"), with the
 *       ring's ink standing in the accent, the instrument in front and the stage's pose then, and what the
 *       stand-in says of it. And what is left at the end: no ink of the pen, the pen away, and on the board
 *       three steps, two arrows, the person's line, her ring and her word. A picture is kept of each mark.
 *
 * The page must be built (npm run build).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium, webkit } from "playwright";

import { apart, at, far, read } from "./pen-pixels.mjs";
import { ORIGIN, serve } from "./pen-serve.mjs";
import { board } from "./pen-shots-board.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    build: { type: "string", default: fileURLToPath(new URL("../public/", import.meta.url)) },
    out: { type: "string", default: "./artifacts/workroom/pen" },
    before: { type: "string" },
    scheme: { type: "string", default: "light" },
    engine: { type: "string", default: "chromium" },
    window: { type: "string" },
    density: { type: "string", default: "1" },
  },
});
const what = positionals[0] ?? "ink";

/** The paced demo: a request, then five changes drawn one after another with nobody speaking. */
const DEMO = "replay";
const WINDOW = { width: 1600, height: 900 };
/** How long the strokes go on: longer than hands on the canvas take to hold her work (3 s), shorter than the quiet in the demo. */
const STROKES_MS = 4000;
/** A mark is gone 2.35 s after the pen lifts. */
const GONE_MS = 2500;

let failed = 0;
function check(ok, words) {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok" : "not ok"}  ${words}`);
}

/** The built page in a window of its own, read from disk. */
async function open(browser, build, size, density = 1) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: density, colorScheme: values.scheme });
  await serve(context, resolve(build));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${ORIGIN}/`);
  await page.waitForSelector("#instruments button");
  return { context, page, errors };
}

/** One stroke of the browser's own pointer: down at the first place, through the rest, up at the last. */
async function stroke(page, places) {
  const [[x, y], ...rest] = places;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const [toX, toY] of rest) await page.mouse.move(toX, toY);
  await page.mouse.up();
}

/** The places of a ring round a point, as a hand draws one: it comes back to where it began. */
const ring = (x, y, across, down, count = 36) => Array.from({ length: count + 1 }, (_, n) => [Math.round(x + across * Math.cos((n / count) * 2 * Math.PI)), Math.round(y + down * Math.sin((n / count) * 2 * Math.PI))]);

/** Where things stand in the window, as they are drawn now. */
const boxes = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      ["persona", "canvas", "surface", "dock", "pen-ink"].map((id) => {
        const box = document.getElementById(id).getBoundingClientRect();
        return [id, { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height }];
      }),
    ),
  );

/** What a press at the middle of each of these would meet: the thing itself, the pen's layer, or something else. */
const met = (page, selectors) =>
  page.evaluate((list) => {
    const answers = {};
    for (const selector of list) {
      const el = document.querySelector(selector);
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      answers[selector] = !hit ? "nothing" : el.contains(hit) ? "itself" : hit.closest("#pen-ink") ? "the pen's layer" : hit.id || hit.tagName.toLowerCase();
    }
    return answers;
  }, selectors);

/** The demo, with the stage held in a pose, up to the stretch in which her first changes are drawn in silence. */
async function atWork(browser, pose, withPen) {
  const { context, page, errors } = await open(browser, values.build, WINDOW);
  await page.selectOption("#source", DEMO);
  if (withPen) {
    await page.click("#pen-toggle");
    check((await page.getAttribute("#room", "data-pen")) === "up" && (await page.getAttribute("#pen-toggle", "aria-pressed")) === "true", `${pose}: the button takes the pen up`);
  }
  // With the pen up these two presses are the check: a layer that lay over the bar or the dock would take them.
  await page.click(`#pose button[data-pose="${pose}"]`);
  await page.waitForFunction((to) => document.getElementById("stage").dataset.rest === to, pose, { timeout: 10_000 });
  // The stage, the work and her line, written down with the page's own time whenever one of them changes.
  await page.evaluate(() => {
    const stage = document.getElementById("stage");
    window.penLooks = [];
    let last = "";
    const note = () => {
      const now = [stage.dataset.pose, stage.dataset.work, document.getElementById("work").dataset.state, document.getElementById("status").textContent].join(" | ");
      if (now !== last) window.penLooks.push([performance.now(), (last = now)]);
      requestAnimationFrame(note);
    };
    note();
  });
  const chosen = await page.getAttribute(`#pose button[data-pose="${pose}"]`, "aria-checked");
  await page.click("#toggle");
  if (withPen) check(chosen === "true" && (await page.getAttribute("#toggle", "data-state")) !== "idle", `${pose}: with the pen up the bar's Stage control and the dock's Start took their presses`);
  await page.waitForFunction(() => document.getElementById("work").dataset.state === "working", null, { timeout: 60_000 });
  return { context, page, errors, began: await page.evaluate(() => performance.now()) };
}

/** Rings on the canvas, one after another, until the strokes have gone on for their time. Answers how many. */
async function rings(page, surface, since) {
  let made = 0;
  while (Date.now() - since < STROKES_MS) {
    await stroke(page, ring(surface.left + surface.width * (0.3 + 0.08 * (made % 5)), surface.top + surface.height * (0.4 + 0.06 * (made % 3)), 44, 28));
    made += 1;
  }
  return made;
}

async function ink(browser, pose) {
  // --- The pen up -------------------------------------------------------------------------------
  {
    const { context, page, errors } = await atWork(browser, pose, true);
    const where = await boxes(page);
    const accent = await page.evaluate(() => {
      const probe = document.createElement("i");
      probe.style.color = "var(--accent)";
      document.getElementById("room").append(probe);
      const colour = getComputedStyle(probe).color.match(/\d+/g).slice(0, 3).map(Number);
      probe.remove();
      return colour;
    });

    const under = await met(page, ["#pen-toggle", '#pose button[data-pose="auto"]', "#turn-toggle", "#remote-toggle", "#lab-toggle", "#source", "#toggle", "#say-text", "#persona", "#surface", "#instruments button"]);
    const kept = ["#pen-toggle", '#pose button[data-pose="auto"]', "#turn-toggle", "#remote-toggle", "#lab-toggle", "#source", "#toggle", "#say-text"];
    const covered = ["#persona", "#surface", "#instruments button"];
    check(kept.every((selector) => under[selector] === "itself") && covered.every((selector) => under[selector] === "the pen's layer"), `${pose}: with the pen up a press meets the bar's tools and the dock's controls themselves, and the pen's layer over her panel, the canvas and an instrument's tab (${JSON.stringify(under)})`);
    check(Math.abs(where["pen-ink"].top - (await page.evaluate(() => document.querySelector(".bar").getBoundingClientRect().bottom))) < 0.5 && where["pen-ink"].bottom === WINDOW.height, `${pose}: the layer lies from the bar's foot (${where["pen-ink"].top}) to the room's foot (${where["pen-ink"].bottom})`);
    // The pointer over the layer: the stylesheet's picture of a pen, which the browser can read, and a crosshair behind it.
    const pointer = await page.evaluate(async () => {
      const cursor = getComputedStyle(document.getElementById("pen-ink")).cursor;
      const picture = new Image();
      picture.src = /url\("(.+?)"\)/.exec(cursor)?.[1] ?? "";
      await picture.decode().catch(() => {});
      return { wide: picture.naturalWidth, tall: picture.naturalHeight, rest: cursor.replace(/url\(".+?"\)/, "a picture") };
    });
    check(pointer.wide === 24 && pointer.tall === 24 && pointer.rest === "a picture 3 21, crosshair", `${pose}: over the stage the pointer is a pen: ${pointer.rest}, the picture ${pointer.wide} by ${pointer.tall}`);

    // One stroke across her panel, the seam and the canvas.
    const since = Date.now();
    const y = Math.round(where.canvas.top + where.canvas.height * 0.55);
    const from = where.persona.left + where.persona.width * 0.3;
    const to = where.canvas.left + where.canvas.width * 0.7;
    // Forty-eight places a hand's width apart, and one in the middle of the seam, which is narrower than that.
    const seam = Math.round((where.persona.right + where.canvas.left) / 2);
    const across = [...Array.from({ length: 48 }, (_, n) => Math.round(from + ((to - from) * n) / 47)), seam].sort((a, b) => a - b);
    const way = across.map((x, n) => [x, Math.round(y + 14 * Math.sin(n / 4))]);
    await stroke(page, way);
    const inked = await page.screenshot({ type: "png" });
    await page.evaluate(() => (document.getElementById("pen-ink").style.visibility = "hidden"));
    const bare = await page.screenshot({ type: "png" });
    await page.evaluate(() => (document.getElementById("pen-ink").style.visibility = ""));
    const named = values.scheme === "light" ? `ink-${pose}` : `ink-${pose}-${values.scheme}`;
    writeFileSync(join(values.out, `${named}.png`), inked);
    writeFileSync(join(values.out, `${named}-layer-hidden.png`), bare);

    // The rest of the four seconds: rings on the canvas, which with the pen away would be the person's hands on it.
    const made = await rings(page, where.surface, since);
    const lifted = Date.now();
    const looks = await page.evaluate(() => window.penLooks);
    const [pictureInked, pictureBare] = [read(inked), read(bare)];

    // Twelve of the way's places: the one in the seam, and eleven spread over the rest.
    const places = [way[across.indexOf(seam)], ...Array.from({ length: 11 }, (_, n) => way.filter(([px]) => px !== seam)[2 + n * 4])];
    const seen = places.filter(([px, py]) => far(at(pictureInked, px, py), accent) <= 12).length;
    const onHer = places.filter(([px]) => px < where.persona.right).length;
    const onCanvas = places.filter(([px]) => px > where.canvas.left).length;
    check(seen === 12, `${pose}: the ink's colour (${accent.join(", ")}) read in a picture at ${seen} of 12 places along the pointer's way: ${onHer} over her panel, ${12 - onHer - onCanvas} over the seam, ${onCanvas} over the canvas`);
    const withoutInk = places.filter(([px, py]) => far(at(pictureBare, px, py), accent) > 12).length;
    check(withoutInk === 12, `${pose}: and at none of them with the layer not shown (${12 - withoutInk} of 12 are the accent without ink)`);

    const floorFrom = Math.ceil(Math.max(where.persona.bottom, where.canvas.bottom)) + 3;
    const floor = apart(pictureInked, pictureBare, { top: floorFrom });
    const above = apart(pictureInked, pictureBare, { bottom: floorFrom });
    check(floor.count === 0 && above.count > 500, `${pose}: no pixel changed in the floor's mirror image, from ${floorFrom} px down, between the picture with the ink and the one without (${floor.count} changed${floor.first ? `, the first at ${floor.first.join(", ")}` : ""}; ${above.count} changed above it, where the ink is)`);

    const last = looks[looks.length - 1][1];
    const [posed, work, bar, line] = last.split(" | ");
    check(posed === pose && work === "running" && bar !== "held" && line !== "Paused", `${pose}: ${((lifted - since) / 1000).toFixed(1)} s into strokes with the pen up (one across, ${made} rings on the canvas) the stage is ${posed}, her work is ${work}, the canvas bar ${bar}, her line "${line}"`);

    await page.waitForTimeout(GONE_MS - (Date.now() - lifted));
    const left = await page.evaluate(() => document.getElementById("pen-ink").childElementCount);
    check(left === 0, `${pose}: ${((Date.now() - lifted) / 1000).toFixed(1)} s after the last lift #pen-ink has ${left} children`);
    // A press with the pen up, on an instrument's tab: the tab does not take it, and a dot of ink is left there.
    const front = () => page.evaluate(() => document.querySelector('#instruments [aria-selected="true"]').id);
    const tab = await page.evaluate(() => {
      const box = document.getElementById("desk-tab-board").getBoundingClientRect();
      return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)];
    });
    await stroke(page, [tab]);
    const dotted = read(await page.screenshot({ type: "png" }));
    check((await front()) === "desk-tab-sheet", `${pose}: with the pen up a press on the Board's tab leaves the Sheet in front`);
    check(far(at(dotted, tab[0], tab[1]), accent) <= 12 && far(at(dotted, tab[0] + 8, tab[1]), accent) > 12, `${pose}: a press that does not move leaves a dot of ink where it was, and none 8 px beside it`);
    await page.keyboard.press("Escape");
    check((await page.getAttribute("#room", "data-pen")) === null && !(await page.evaluate(() => document.getElementById("pen-ink").hidden)), `${pose}: Escape puts the pen away, and its layer is drawn while the dot stands`);
    // With the pen away the same press is the tab's own, through the ink that still stands over it.
    await stroke(page, [tab]);
    check((await front()) === "desk-tab-board", `${pose}: with the pen away the same press, through the dot, brings the Board in front`);
    await page.waitForTimeout(GONE_MS);
    check(await page.evaluate(() => document.getElementById("pen-ink").hidden && document.getElementById("pen-ink").childElementCount === 0), `${pose}: with the dot gone the layer holds nothing and is not drawn`);
    check(errors.length === 0, `${pose}: no error on the page with the pen up (${errors.join(" | ") || "none"})`);
    await context.close();
  }

  // --- The pen away: the same rings are hands on the canvas ---------------------------------------------
  {
    const { context, page, errors, began } = await atWork(browser, pose, false);
    const where = await boxes(page);
    const since = Date.now();
    const made = await rings(page, where.surface, since);
    await page.waitForTimeout(600);
    const looks = await page.evaluate(() => window.penLooks);
    const held = looks.find(([t, state]) => t >= began && state.split(" | ")[1] === "held");
    check(Boolean(held), `${pose}: the same strokes with the pen away (${made} rings on the canvas) hold her work${held ? ` ${((held[0] - began) / 1000).toFixed(1)} s in: ${held[1]}` : `: never (${looks[looks.length - 1][1]})`}`);
    check(errors.length === 0, `${pose}: no error on the page with the pen away (${errors.join(" | ") || "none"})`);
    await context.close();
  }
}

/** The bar's tools and what bounds them, at the window's width as it is. */
const bar = (page) =>
  page.evaluate(() => {
    const tools = document.querySelector(".bar-tools").getBoundingClientRect();
    const whole = document.querySelector(".bar");
    const pen = document.getElementById("pen-toggle");
    return {
      left: tools.left,
      right: tools.right,
      inner: document.documentElement.clientWidth - parseFloat(getComputedStyle(whole).paddingInlineEnd),
      name: document.querySelector(".mark").getBoundingClientRect().right,
      foot: whole.getBoundingClientRect().bottom,
      pen: pen ? Math.round(pen.getBoundingClientRect().width) : null,
      // What of it is drawn: its words, or its sign alone. And what it is called, which is the same at any width.
      reads: pen ? [...pen.children].filter((part) => getComputedStyle(part).display !== "none").map((part) => (part.matches("svg") ? "its sign" : part.textContent)).join(" and ") : null,
      called: pen ? pen.getAttribute("aria-label") : null,
      tip: pen ? pen.title : null,
    };
  });

async function bars(browser) {
  const { context, page, errors } = await open(browser, values.build, { width: 1280, height: 800 });
  const old = values.before ? await open(browser, values.before, { width: 1280, height: 800 }) : null;
  for (const width of [1280, 831, 830, 760, 741, 740, 700, 681, 680, 600, 581]) {
    await page.setViewportSize({ width, height: 800 });
    const now = await bar(page);
    writeFileSync(join(values.out, `bar-${width}.png`), await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height: Math.round(now.foot) } }));
    const fits = now.right <= now.inner + 1 && now.left >= now.name;
    check(fits && now.pen > 0, `at ${width} px the bar's tools lie from ${now.left.toFixed(0)} to ${now.right.toFixed(0)}: inside the bar's inner edge (${now.inner.toFixed(0)}) and clear of the page's name (${now.name.toFixed(0)}); the pen's button is ${now.pen} px wide and shows ${now.reads === "its sign" ? "its sign" : `"${now.reads}"`}`);
    // Never the one word "Pen", which the board's own pen reads: its words whole, or its sign alone. Its name
    // (as the browser's own role query finds it) and its tooltip say Vanishing pen at every width.
    const named = await page.getByRole("button", { name: "Vanishing pen", exact: true }).count();
    const wanted = width > 830 ? "Vanishing pen" : "its sign";
    check(now.reads === wanted && named === 1 && now.called === "Vanishing pen" && now.tip.startsWith("Vanishing pen. "), `at ${width} px it shows ${now.reads === "its sign" ? "its sign alone" : `"${now.reads}"`}, ${named} button of the page is called "Vanishing pen", and its tooltip begins "${now.tip.slice(0, 14)}"`);
  }
  for (const width of [580, 500, 375]) {
    await page.setViewportSize({ width, height: 800 });
    const now = await bar(page);
    check(now.pen === 0, `at ${width} px the pen's button is not shown`);
    const clip = { x: 0, y: 0, width, height: Math.round(now.foot) };
    const picture = await page.screenshot({ type: "png", clip });
    writeFileSync(join(values.out, `bar-${width}.png`), picture);
    if (!old) {
      console.log(`not run  at ${width} px the bar's picture against the build before the pen: no --before was given`);
      continue;
    }
    await old.page.setViewportSize({ width, height: 800 });
    const was = await old.page.screenshot({ type: "png", clip });
    writeFileSync(join(values.out, `bar-${width}-before.png`), was);
    const differ = apart(read(picture), read(was));
    check(differ.count === 0, `at ${width} px the bar's picture (${width} by ${clip.height}) is to the pixel what it is on the build before the pen (${differ.count} pixels differ${differ.first ? `, the first at ${differ.first.join(", ")}` : ""})`);
  }
  check(errors.length === 0 && (!old || old.errors.length === 0), `no error on the page (${[...errors, ...(old?.errors ?? [])].join(" | ") || "none"})`);
  await context.close();
  await old?.context.close();
}

// --- What a mark is read as ---------------------------------------------------------------------------------

/** The demos the marks are made after, and the words each one's last line ends with. */
const PLAYED = { budget: "travel is the biggest line.", deck: "what we need from the room.", page: "and the preview is live." };
/** How long after a lift the row is waited for (a mark settles 0.7 s after it), and her answer after that. */
const ROW_MS = 4000;
const SAID_MS = 15_000;

/** What the page shows of the call at this moment. */
const showing = (page) =>
  page.evaluate(() => ({
    row: document.getElementById("heard").hidden ? null : document.getElementById("heard-words").textContent,
    caption: document.getElementById("captions").textContent,
    speaking: document.getElementById("persona").hasAttribute("data-speaking"),
    pose: document.getElementById("stage").dataset.pose,
    work: document.getElementById("work").dataset.state,
    ink: document.getElementById("pen-ink").childElementCount,
  }));

/** She is not speaking, and has not been for a moment: the floor is free for the stand-in to say a mark. */
async function silent(page) {
  await page.waitForFunction(() => !document.getElementById("persona").hasAttribute("data-speaking"), null, { timeout: 60_000, polling: 50 });
  await page.waitForTimeout(700);
}

/** Starts a demo by the dock's own controls and waits until its last line has been said. */
async function play(page, id) {
  if ((await page.getAttribute("#toggle", "data-state")) !== "idle") {
    await page.click("#toggle");
    // For half a second after a call ends its button takes no press: one made then was aimed at "End".
    await page.waitForTimeout(800);
  }
  await page.selectOption("#source", id);
  await page.click("#toggle");
  await page.waitForFunction((end) => document.getElementById("captions").textContent.endsWith(end) && !document.getElementById("persona").hasAttribute("data-speaking"), PLAYED[id], { timeout: 240_000, polling: 100 });
  await page.waitForTimeout(1500);
}

/** Holds the stage in a pose by the bar's control, and waits for it to come to rest there. */
async function hold(page, pose) {
  await page.click(`#pose button[data-pose="${pose}"]`);
  await page.waitForFunction((to) => document.getElementById("stage").dataset.rest === to && document.getElementById("stage").dataset.moving === "false", pose, { timeout: 15_000 });
  await page.waitForTimeout(600);
}

/**
 * Where things of the page are drawn in the window at this moment, as the browser says: boxes with `left`,
 * `top`, `right`, `bottom`. On a panel turned in depth a box is the one round the thing as it is drawn.
 */
const drawnAt = (page, asked) =>
  page.evaluate((list) => {
    const round = (boxes) => {
      const [left, top, right, bottom] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top)), Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom))];
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const of = (el) => el.getBoundingClientRect();
    /** The text an element holds, as it is drawn: narrower than the element. */
    const textOf = (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    /** A cell of the sheet's grid by its name: the grid's first row and first column are its letters and numbers. */
    const cell = (name) => document.querySelector(".sheet-scroll table").rows[Number(name.slice(1))].cells[name.charCodeAt(0) - 64];
    const answers = {};
    for (const [key, [kind, a, b]] of Object.entries(list)) {
      if (kind === "cells") answers[key] = { ...round([of(cell(a)), of(cell(b ?? a))]), holds: cell(a).textContent };
      else if (kind === "figure") answers[key] = { ...round([textOf(cell(a))]), holds: cell(a).textContent };
      else if (kind === "part") {
        // The slide in front is the largest drawing of the part: the strip's small ones are passed over.
        const all = [...document.querySelectorAll(`#desk-panel-slides [data-part="${a}"]`)].filter((el) => of(el).width > 0).sort((one, other) => of(other).width - of(one).width);
        answers[key] = all.length ? { ...round([of(all[0])]), text: round([textOf(all[0])]), holds: all[0].textContent } : null;
      } else if (kind === "lines") {
        const rows = [...document.querySelector("#desk-panel-code .code-ink").children].slice(a - 1, b ?? a);
        answers[key] = { ...round(rows.map((row) => textOf(row)).filter((box) => box.width > 0)), holds: rows.map((row) => row.textContent).join("\n"), file: document.querySelector("#desk-panel-code .code-title").textContent };
      } else if (kind === "id") answers[key] = round([of(document.getElementById(a))]);
      else if (kind === "one") answers[key] = round([of(document.querySelector(a))]);
    }
    return answers;
  }, asked);

/** A ring as a hand draws one round a box of the window: an oval that passes `pad` pixels outside its sides. */
const around = (box, pad = 12) => ring((box.left + box.right) / 2, (box.top + box.bottom) / 2, box.width / 2 + pad, box.height / 2 + pad, Math.max(36, Math.round((box.width + box.height) / 8)));

/** A line a hand draws under a thing: a little under its foot, a little past each of its ends. */
const under = (box, by = 2) => Array.from({ length: 9 }, (_, n) => [Math.round(box.left - 3 + ((box.width + 6) * n) / 8), Math.round(box.bottom + by)]);

/**
 * One mark by the browser's own pointer, and what follows from it.
 *
 * @param {import("playwright").Page} page
 * @param {string} pose the pose the stage is held in
 * @param {string} name what the mark is, for the lines printed and the picture kept
 * @param {number[][]} way the pointer's way, in points of the window
 * @param {{row: string | RegExp, says?: string | RegExp, round?: {left: number, top: number, right: number, bottom: number}, accent: number[], density: number, tag: string}} want
 *   `row`: what the row is to read. `says`: how the stand-in's answer is to end; left out, she is to say nothing.
 *   `round`: a box of the window the ink is to lie round
 */
async function marked(page, pose, name, way, want) {
  await silent(page);
  const before = await showing(page);
  await stroke(page, way);
  const lifted = Date.now();
  const inked = await page.evaluate(() => {
    const paths = document.querySelectorAll("#pen-ink path");
    const box = paths.length ? paths[paths.length - 1].getBoundingClientRect() : null;
    return box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null;
  });
  const fits = (text, wanted) => text !== null && (wanted instanceof RegExp ? wanted.test(text) : text === wanted);
  // A row that read so before the mark proves nothing until the mark has settled and the row was written again.
  if (fits(before.row, want.row)) await page.waitForTimeout(900);
  // The row is read by looking again and again, as a person would see it change.
  let now = await showing(page);
  while (!fits(now.row, want.row) && Date.now() - lifted < ROW_MS) {
    await page.waitForTimeout(50);
    now = await showing(page);
  }
  const picture = await page.screenshot({ type: "png" });
  writeFileSync(join(values.out, `marks-${want.tag}-${pose}-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`), picture);
  check(fits(now.row, want.row), `${pose}: ${name}: ${((Date.now() - lifted) / 1000).toFixed(1)} s after the lift the row reads "${now.row}"${fits(now.row, want.row) ? "" : ` (wanted ${want.row}; before the mark it read "${before.row}")`}`);

  // The ink, in the picture: the accent at places along the pointer's way. And round the thing, by the browser's own boxes.
  const seen = read(picture);
  const places = Array.from({ length: 8 }, (_, n) => way[Math.floor((n * (way.length - 1)) / 8)]);
  const coloured = places.filter(([x, y]) => far(at(seen, x * want.density, y * want.density), want.accent) <= 16).length;
  const holds = !want.round || (inked && inked.left <= want.round.left && inked.top <= want.round.top && inked.right >= want.round.right && inked.bottom >= want.round.bottom);
  check(coloured >= Math.min(places.length, new Set(places.map(String)).size) - 1 && Boolean(holds), `${pose}: ${name}: the ink is read in the picture at ${coloured} of ${places.length} places along the pointer's way${want.round ? `, and its box (${inked ? [inked.left, inked.top, inked.right, inked.bottom].map(Math.round).join(", ") : "none"}) ${holds ? "holds" : "DOES NOT hold"} the thing's as the browser draws it (${[want.round.left, want.round.top, want.round.right, want.round.bottom].map(Math.round).join(", ")})` : ""}`);

  if (want.says !== undefined) {
    let said = now;
    const ends = (text) => (want.says instanceof RegExp ? want.says.test(text) : text.endsWith(want.says));
    while (!(ends(said.caption) && !said.speaking && said.caption !== before.caption) && Date.now() - lifted < SAID_MS) {
      await page.waitForTimeout(100);
      said = await showing(page);
    }
    check(ends(said.caption) && said.caption !== before.caption, `${pose}: ${name}: the stand-in says "${said.caption}"${ends(said.caption) ? "" : ` (wanted it to end ${want.says})`}`);
  } else {
    await page.waitForTimeout(2600);
    const said = await showing(page);
    check(said.caption === before.caption && !said.speaking, `${pose}: ${name}: the stand-in says nothing of it (her last words stand: "${said.caption.slice(-40)}")`);
  }
  const left = Math.max(0, GONE_MS - (Date.now() - lifted));
  await page.waitForTimeout(left);
  const after = await showing(page);
  check(after.ink === 0 && after.pose === pose && after.work !== "held", `${pose}: ${name}: ${((Date.now() - lifted) / 1000).toFixed(1)} s after the lift the ink is gone (${after.ink} left), the stage is ${after.pose} and the work is ${after.work}`);
}

/**
 * Dots made while the stage turns, on the sheet: at each, the cell the browser itself finds under the
 * pointer as the pen lifts (asked on the way down to the pen's own listener, in the same frame) against
 * what the row then says the page read. The browser is also asked a pixel and a half to each side: on a
 * cell's edge line it finds the cell beyond the line on top and the cell the line belongs to under it, and
 * the page reads the cell by its box. That near an edge either cell is right.
 */
async function turning(page) {
  await page.evaluate(() => {
    window.penLifts = [];
    const named = (x, y) => {
      const under = document.elementsFromPoint(x, y).find((el) => el.closest(".sheet-scroll td"));
      const cell = under ? under.closest("td") : null;
      return cell ? `${String.fromCharCode(64 + cell.cellIndex)}${cell.parentNode.rowIndex}` : null;
    };
    document.addEventListener(
      "pointerup",
      (event) => {
        window.penLifts.push({
          moving: document.getElementById("stage").dataset.moving,
          depth: Number(document.getElementById("canvas").style.getPropertyValue("--depth")),
          cell: named(event.clientX, event.clientY),
          beside: [...new Set([[0, -1.5], [0, 1.5], [-1.5, 0], [1.5, 0]].map(([x, y]) => named(event.clientX + x, event.clientY + y)))],
        });
      },
      true,
    );
  });
  const canvas = (await boxes(page)).canvas;
  let agreed = 0;
  let edged = 0;
  let inFlight = 0;
  const told = [];
  // To depth and back three times, the dot later into each turn than into the last, at a place of its own.
  for (const [n, [pose, after]] of [["depth", 90], ["flat", 90], ["depth", 200], ["flat", 200], ["depth", 320], ["flat", 320]].entries()) {
    const point = [Math.round(canvas.left + canvas.width * (0.3 + 0.06 * n)), Math.round(canvas.top + canvas.height * (0.3 + 0.05 * n))];
    await silent(page);
    await page.mouse.move(point[0], point[1]);
    await page.click(`#pose button[data-pose="${pose}"]`);
    await page.mouse.move(point[0], point[1]);
    await page.waitForTimeout(after);
    await page.mouse.down();
    await page.mouse.up();
    const lift = (await page.evaluate(() => window.penLifts)).pop();
    // The row, once the dot has settled: "Marked D7, empty", "Marked C3: $6,400".
    await page.waitForTimeout(900);
    let row = (await showing(page)).row;
    for (let waited = 0; waited < 3000 && !/^Marked /.test(row ?? ""); waited += 100) {
      await page.waitForTimeout(100);
      row = (await showing(page)).row;
    }
    const read = /^Marked ([A-Z]+\d+)[:,]/.exec(row ?? "")?.[1] ?? null;
    if (lift.moving === "true") inFlight += 1;
    // Well inside a cell the page must read that cell; within a pixel and a half of an edge, one of the two.
    // (Measured at rest: the two differ on the last line of pixels of a cell, 0.5 to 1.25 px, and nowhere else.)
    const atEdge = lift.beside.some((each) => each !== lift.cell);
    if (lift.cell !== null && (read === lift.cell || (atEdge && lift.beside.includes(read)))) agreed += 1;
    if (atEdge) edged += 1;
    told.push(`to ${pose}, ${after} ms in (${lift.moving === "true" ? `turning, ${lift.depth.toFixed(2)} of the way to depth` : "at rest"}): the browser finds ${lift.cell} under the pointer${atEdge ? ` (and ${lift.beside.filter((each) => each !== lift.cell).join(", ")} a pixel and a half away)` : ""}, the page read "${row}"`);
    await page.waitForFunction((to) => document.getElementById("stage").dataset.rest === to && document.getElementById("stage").dataset.moving === "false", pose, { timeout: 15_000 });
    await page.waitForTimeout(GONE_MS);
  }
  for (const line of told) console.log(`      ${line}`);
  check(inFlight >= 4 && agreed === 6, `while the stage turns: of 6 dots, ${inFlight} were lifted with the stage in flight, and ${agreed} were read as the cell the browser finds under the pointer at the lift (${edged} of them lay within a pixel and a half of a cell's edge, where either cell is right)`);
}

async function marks(browser) {
  const [wide, tall] = (values.window ?? `${WINDOW.width}x${WINDOW.height}`).split("x").map(Number);
  const density = Number(values.density) || 1;
  const tag = `${values.engine}-${wide}x${tall}@${density}`;
  const { context, page, errors } = await open(browser, values.build, { width: wide, height: tall }, density);
  page.on("console", (message) => {
    // WebKit, handed a build by routing, cannot load the pictures of its own media controls and says so: those lines are the engine's.
    if (message.type() === "error" && !/^Failed to load resource|^Button failed to load, iconName = /.test(message.text())) errors.push(message.text());
  });
  const accent = await page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--accent)";
    document.getElementById("room").append(probe);
    const colour = getComputedStyle(probe).color.match(/\d+/g).slice(0, 3).map(Number);
    probe.remove();
    return colour;
  });
  const how = { accent, density, tag };
  const penUp = async () => {
    if ((await page.getAttribute("#room", "data-pen")) !== "up") await page.click("#pen-toggle");
  };
  console.log(`# ${tag}, ${values.scheme}`);

  // --- The sheet: the budget demo ---------------------------------------------------------------------------
  await play(page, "budget");
  for (const pose of ["flat", "depth"]) {
    await hold(page, pose);
    await penUp();
    const flat = pose === "flat";
    // Other places in each pose: the same place marked again within twenty seconds is shown and not said again.
    const [one, row, block, lined] = flat ? ["D3", ["A4", "E4"], ["B2", "E5"], "B2"] : ["C3", ["A5", "E5"], ["B2", "D3"], "C5"];
    const where = await drawnAt(page, { one: ["cells", one], row: ["cells", ...row], block: ["cells", ...block], lined: ["figure", lined], boxed: ["cells", "C2"], her: ["id", "persona"], canvas: ["id", "canvas"], dock: ["id", "dock"] });
    const SAYS = {
      D3: ["Marked D3: $9,300", "That's cell D3 of Sheet1 (Travel, Q3), which holds $9,300."],
      C3: ["Marked C3: $6,400", "That's cell C3 of Sheet1 (Travel, Q2), which holds $6,400."],
      "A4:E4": ["Marked A4:E4, 5 cells", "That's cells A4 to E4 of Sheet1, 5 cells, from Catering to $3,000."],
      "A5:E5": ["Marked A5:E5, 5 cells", "That's cells A5 to E5 of Sheet1, 5 cells, from Workshops to $3,000."],
      "B2:E5": ["Marked B2:E5, 16 cells", "That's cells B2 to E5 of Sheet1, 16 cells, from $4,200 to $3,000."],
      "B2:D3": ["Marked B2:D3, 6 cells", "That's cells B2 to D3 of Sheet1, 6 cells, from $4,200 to $9,300."],
      B2: ["Marked B2: $4,200", "That's cell B2 of Sheet1 (Venue, Q1), which holds $4,200."],
      C5: ["Marked C5: $3,000", "That's cell C5 of Sheet1 (Workshops, Q2), which holds $3,000."],
      C2: ["Marked C2: $4,200", "That's cell C2 of Sheet1 (Venue, Q2), which holds $4,200."],
    };
    const wanted = (name, round) => ({ row: SAYS[name][0], says: SAYS[name][1], round, ...how });
    await marked(page, pose, `a ring round the cell ${one}`, around(where.one), wanted(one, where.one));
    await marked(page, pose, `a ring round the row ${row.join(":")}`, around(where.row), wanted(row.join(":"), where.row));
    await marked(page, pose, `a ring round the block ${block.join(":")}`, around(where.block), wanted(block.join(":"), where.block));
    await marked(page, pose, `a line under the figure in ${lined}`, under(where.lined), wanted(lined));
    // Under the cell's own box, a little below its lower edge. Flat only: on a panel turned in depth that
    // edge slopes, and the browser says where a box round the cell is, not where its corners are. (A cell that
    // is wholly in view in a narrow window too: a line that runs on under the chart beside the grid is read as
    // the cell and the chart.)
    if (flat) await marked(page, pose, "a line under the cell C2", under({ ...where.boxed, left: where.boxed.left + 10, width: where.boxed.width - 20 }, 3), wanted("C2"));
    // Her panel: a line across her picture.
    const her = where.her;
    const across = Array.from({ length: 9 }, (_, n) => [Math.round(her.left + her.width * (0.25 + 0.06 * n)), Math.round(her.top + her.height * (0.3 + 0.02 * Math.sin(n)))]);
    await marked(page, pose, "a mark over her panel", across, { row: "Marked Mira's panel", says: "That's me.", ...how });
    // In depth her panel is drawn slanted, and the box the browser gives round it stands off its head toward
    // the seam: a mark there, in the box and over the panel, is on the wall behind her.
    if (!flat) {
      const over = Array.from({ length: 5 }, (_, n) => [Math.round(her.right - 60 + n * 8), Math.round(her.top + 7 + (n % 2) * 2)]);
      const hit = await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).some((el) => el.id === "persona"), over[2]);
      check(!hit, `${pose}: ${Math.round(over[2][1] - her.top)} px under the head of the box round her panel, ${Math.round(her.right - over[2][0])} px from the seam, the browser finds ${hit ? "her panel" : "no panel"}`);
      await marked(page, pose, "a mark over her panel's head, in the box round it", over, { row: "Marked nothing", ...how });
    }
    // The floor, beside the dock: no place of the canvas and not her panel.
    const floor = Math.round(Math.max(where.her.bottom, where.canvas.bottom) + (tall - Math.max(where.her.bottom, where.canvas.bottom)) * 0.5);
    const beside = Array.from({ length: 9 }, (_, n) => [Math.round(where.dock.left * (0.2 + 0.07 * n)), floor + (n % 2) * 6]);
    await marked(page, pose, "a mark over the floor", beside, { row: "Marked nothing", ...how });
  }
  await hold(page, "flat");
  await turning(page);
  await page.keyboard.press("Escape");
  check((await page.getAttribute("#room", "data-pen")) === null, "Escape puts the pen away");

  // --- The slides: the deck demo ----------------------------------------------------------------------------
  await hold(page, "flat");
  await play(page, "deck");
  for (const pose of ["flat", "depth"]) {
    await hold(page, pose);
    await penUp();
    const where = await drawnAt(page, { title: ["part", "title"], subtitle: ["part", "subtitle"] });
    if (pose === "flat") await marked(page, pose, "a ring round the slide's title", around(where.title.text), { row: "Marked slide 1's title", says: `That's slide 1's title, which says ${where.title.holds}.`, round: where.title.text, ...how });
    else await marked(page, pose, "a ring round the slide's line under its title", around(where.subtitle.text), { row: "Marked slide 1's subtitle", says: `That's slide 1's subtitle, which says ${where.subtitle.holds}.`, round: where.subtitle.text, ...how });
  }
  await page.keyboard.press("Escape");

  // --- The code: the sign-up page's demo ----------------------------------------------------------------------
  await hold(page, "flat");
  await play(page, "page");
  for (const pose of ["flat", "depth"]) {
    await hold(page, pose);
    await penUp();
    const where = await drawnAt(page, { lines: ["lines", 3, 8], line: ["lines", 11], preview: ["one", "#desk-panel-code .code-frame"], console: ["one", "#desk-panel-code .code-console-lines"] });
    const file = where.lines.file;
    if (pose === "flat") {
      // The preview is a page of its own inside the page. With the pen up the pen's layer lies over it, so a
      // stroke across it is the pen's from end to end: a ring round the middle of it, well inside its frame.
      const frame = where.preview;
      const middle = { left: frame.left + frame.width * 0.3, right: frame.right - frame.width * 0.3, top: frame.top + frame.height * 0.3, bottom: frame.bottom - frame.height * 0.3, width: frame.width * 0.4, height: frame.height * 0.4 };
      await marked(page, pose, "a ring in the middle of the preview", around(middle), { row: "Marked the preview", says: /^That's the preview of the code, .+[.]$/, round: middle, ...how });
    } else {
      // The console's lines, under the preview: a line drawn under the first of them.
      const first = { ...where.console, right: where.console.left + Math.min(160, where.console.width), width: Math.min(160, where.console.width), bottom: where.console.top + Math.min(22, where.console.height) };
      await marked(page, pose, "a line under the console's first line", under(first, 1), { row: "Marked the console", says: /^That's the console of the code, .+[.]$/, ...how });
    }
    // The row names the lines as the tools spell them; the stand-in says them as a person does, and ends its
    // sentence once: a line of code that ends in a semicolon has no full stop after it.
    if (pose === "flat") await marked(page, pose, `a ring round lines 3 to 8 of ${file}`, around(where.lines), { row: `Marked ${file}, lines 3 to 8`, says: `That's lines 3 to 8 of ${file}.`, round: where.lines, ...how });
    else await marked(page, pose, `a ring round line 11 of ${file} ("${where.line.holds.trim()}")`, around(where.line, 9), { row: `Marked ${file}, line 11`, says: new RegExp(`^That's line 11 of ${file.replace(/[.]/g, "[.]")}, which reads .+[.;]$`), round: where.line, ...how });
  }
  await page.keyboard.press("Escape");
  await hold(page, "flat");
  check(errors.length === 0, `no error on the page (${errors.join(" | ").slice(0, 400) || "none"})`);
  await context.close();
}

// --- The pen demo, from the picker to its end -------------------------------------------------------------------

/** The demo's three marks: what the row is to read when each has been read, what is in front then, and how the stand-in's next line ends. */
const DEMO_MARKS = [
  { row: "Marked C4: $9,300", front: "Sheet", says: "That's travel in the second quarter: nine thousand three hundred.", name: "a ring round the cell C4" },
  { row: "Marked A3:E3, 5 cells", front: "Sheet", says: "On it, the catering row.", then: "Make this bold. · marked A3:E3, 5 cells", name: "a ring round the row A3:E3" },
  { row: "Marked shape: Trim travel", front: "Board", says: "That's the last step: trim travel.", name: "a ring round the step Trim travel" },
];

async function demo(browser) {
  const [wide, tall] = (values.window ?? `${WINDOW.width}x${WINDOW.height}`).split("x").map(Number);
  const density = Number(values.density) || 1;
  const tag = `${values.engine}-${wide}x${tall}@${density}`;
  const { context, page, errors } = await open(browser, values.build, { width: wide, height: tall }, density);
  const refused = [];
  page.on("requestfailed", (request) => refused.push(request.url()));
  console.log(`# ${tag}, ${values.scheme}`);
  const choices = await page.evaluate(() => [...document.getElementById("source").options].map((option) => `${option.value}: ${option.textContent}`));
  check(choices.at(-1) === "pen: Demo: A pen that vanishes, and a board to draw on", `the picker's last choice is "${choices.at(-1)}" (${choices.length - 1} demos and a live call)`);
  const accent = await page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--accent)";
    document.getElementById("room").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  // Every writing of the row, as the page makes it, with what stands on the page at that moment.
  await page.evaluate(() => {
    window.penRows = [];
    const words = document.getElementById("heard-words");
    const note = () => {
      const path = document.querySelector("#pen-ink path");
      window.penRows.push({
        row: document.getElementById("heard").hidden ? null : words.textContent,
        ink: document.querySelectorAll("#pen-ink path").length,
        colour: path ? getComputedStyle(path).stroke : null,
        pen: document.getElementById("room").dataset.pen ?? "away",
        pose: document.getElementById("stage").dataset.pose,
        front: document.querySelector('#instruments [role="tab"][aria-selected="true"]')?.textContent ?? null,
      });
    };
    new MutationObserver(note).observe(document.getElementById("heard"), { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  });
  await page.selectOption("#source", "pen");
  await page.click("#toggle");
  await page.mouse.move(2, 2);
  const began = Date.now();
  const rowReads = (text) => page.waitForFunction((want) => !document.getElementById("heard").hidden && document.getElementById("heard-words").textContent === want, text, { timeout: 120_000, polling: "raf" }).then(() => true, () => false);
  const says = (end) => page.waitForFunction((want) => document.getElementById("captions").textContent.endsWith(want), end, { timeout: 60_000, polling: 50 }).then(() => true, () => false);
  for (const mark of DEMO_MARKS) {
    const read = await rowReads(mark.row);
    writeFileSync(join(values.out, `demo-${tag}-${mark.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`), await page.screenshot({ type: "png" }));
    const written = (await page.evaluate(() => window.penRows)).filter((each) => each.row === mark.row)[0] ?? null;
    check(read && written !== null, `${mark.name}: ${((Date.now() - began) / 1000).toFixed(1)} s in, the row reads "${mark.row}"${read ? "" : ` (it never did: the row was written as ${JSON.stringify((await page.evaluate(() => window.penRows)).map((each) => each.row).slice(-4))})`}`);
    if (!written) continue;
    check(written.ink >= 1 && written.colour === accent && written.pen === "away" && written.front === mark.front, `${mark.name}: as the row is written the ring's ink stands in the pen's layer (${written.ink} line, ${written.colour}; the accent is ${accent}), the pen is ${written.pen} (the script's person marks, nobody took it up), the ${written.front} is in front and the stage is ${written.pose}`);
    if (mark.then) check(await rowReads(mark.then), `${mark.name}: with the person's next words the row reads "${mark.then}"`);
    check(await says(mark.says), `${mark.name}: the stand-in then says "${(await showing(page)).caption.slice(-mark.says.length - 12)}"`);
  }
  // The end: her last line said, the last mark gone.
  await page.waitForFunction(() => !document.getElementById("persona").hasAttribute("data-speaking"), null, { timeout: 30_000, polling: 50 }).catch(() => {});
  await page.waitForTimeout(GONE_MS + 600);
  const end = await page.evaluate(() => {
    const board = document.getElementById("desk-panel-board");
    return {
      ink: document.getElementById("pen-ink").childElementCount,
      layer: document.getElementById("pen-ink").hidden,
      pen: document.getElementById("room").dataset.pen ?? "away",
      pose: document.getElementById("stage").dataset.pose,
      items: board.querySelectorAll(".board-item").length,
      name: board.querySelector(".board-svg")?.getAttribute("aria-label") ?? "",
      theirs: board.querySelectorAll('.board-ink [data-by="user"]').length,
      hers: [...board.querySelectorAll('.board-ink [data-by="persona"]')].map((each) => each.getAttribute("data-id")),
      word: board.querySelector('.board-ink text[data-by="persona"]')?.textContent ?? null,
      rows: window.penRows.map((each) => each.row),
    };
  });
  writeFileSync(join(values.out, `demo-${tag}-the-end.png`), await page.screenshot({ type: "png" }));
  const marked = end.rows.filter((row, n) => row !== null && /^Marked /.test(row) && row !== end.rows[n - 1]);
  check(JSON.stringify(marked) === JSON.stringify(DEMO_MARKS.map((mark) => mark.row)), `the rows that read "Marked", in order: ${marked.join(" | ")}`);
  check(end.ink === 0 && end.layer && end.pen === "away", `at the end, ${((Date.now() - began) / 1000).toFixed(1)} s in: #pen-ink has ${end.ink} children and is ${end.layer ? "not drawn" : "drawn"}, the pen is ${end.pen}, the stage ${end.pose}`);
  check(end.theirs === 1 && end.hers.join() === "ring1,when" && end.word === "by Friday", `the board holds the person's line (${end.theirs}), her ring and her word (${end.hers.join(", ")}: "${end.word}"): "${end.name}"`);
  check(errors.length === 0 && refused.length === 0, `no error on the page and nothing asked of the network (${[...errors, ...refused].join(" | ").slice(0, 300) || "none"})`);
  await context.close();
}

mkdirSync(values.out, { recursive: true });
// The full browser, not the headless shell: it draws what a person's browser draws.
const browser = values.engine === "webkit" ? await webkit.launch() : await chromium.launch({ channel: "chromium", args: ["--hide-scrollbars", "--force-color-profile=srgb"] });
try {
  if (what === "ink") for (const pose of ["depth", "flat"]) await ink(browser, pose);
  else if (what === "bar") await bars(browser);
  else if (what === "marks") await marks(browser);
  else if (what === "board") failed += await board(browser, { which: positionals[1], build: resolve(values.build), before: values.before ? resolve(values.before) : null, out: values.out, engine: values.engine });
  else if (what === "demo") await demo(browser);
  else {
    console.error(`there is no look called "${what}": there are ink (the default), bar, marks, board and demo`);
    failed += 1;
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} not ok` : `all ok; the pictures are in ${values.out}`);
process.exitCode = failed ? 1 : 0;
