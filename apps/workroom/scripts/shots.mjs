/**
 * Photographs the page through a scripted call: no key, no microphone, no
 * live session. It plays one of the demos and takes a picture at each moment
 * that demo is there to show, at a 32-inch window and a laptop one, in the
 * light scheme unless told otherwise.
 *
 *   node scripts/shots.mjs --out ./artifacts/workroom/shots [--url http://localhost:8867/] [--demo budget]
 *       [--size big,laptop] [--scheme light,dark] [--lab] [--turn]
 *
 * With --turn the bar's "Turns to you" switch is pressed first, and in the budget, deck and page demos her
 * glance toward the person is one of the moments; without it her panel keeps its place for talk and there is
 * no such moment to picture.
 *
 * The page must already be served (npm run dev, or the built page from server.mjs).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "playwright";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: "./artifacts/workroom/shots" },
    url: { type: "string", default: "http://localhost:8867/" },
    demo: { type: "string", default: "budget" },
    size: { type: "string", default: "big,laptop" },
    scheme: { type: "string", default: "light" },
    lab: { type: "boolean", default: false },
    turn: { type: "boolean", default: false },
  },
});

const SIZES = { big: { width: 2560, height: 1340 }, laptop: { width: 1728, height: 1000 }, small: { width: 1280, height: 800 } };

/**
 * What is true of the page at a moment worth a picture. Each is read inside the page, so each stands alone.
 * The stage says where it rests and what the work is doing; how far she looks back is written on her panel.
 */
const WHEN = {
  /** She has turned to the work. */
  working: () => document.getElementById("stage").dataset.rest === "depth",
  /** She looks back at the person without leaving the work: a moment of a call with "Turns to you" on. */
  glance: () => Number(document.getElementById("persona").style.getPropertyValue("--glance")) > 0.5,
  /** The work is held, and she is with the person. */
  held: () => document.getElementById("stage").dataset.work === "held" && document.getElementById("stage").dataset.rest === "flat",
  /** She is with the person and the work is not over: it goes on behind the talk, or waits for it. */
  aside: () => document.getElementById("stage").dataset.work !== "idle" && document.getElementById("stage").dataset.rest === "flat",
  /** She has turned to the work again. */
  resumed: () => document.getElementById("stage").dataset.rest === "depth",
  /** The work is over, and she is with the person. */
  done: () => document.getElementById("stage").dataset.work === "idle" && document.getElementById("stage").dataset.rest === "flat",
};

/**
 * Each demo's moments, in the order it comes to them. The first three turn to the work, back to the person and
 * to the work again; what brings her back differs: a stop holds the budget and hands hold the page, and the
 * deck's question is asked on the side. The replay is a live call's requests, answered as they are drawn.
 */
const MOMENTS = {
  budget: ["working", "glance", "held", "resumed", "done"],
  deck: ["working", "glance", "aside", "resumed", "done"],
  page: ["working", "glance", "held", "resumed", "done"],
  // Paced: a turn for the first table, her own stop on the third, the turn for what finishes it, the end.
  replay: ["working", "held", "resumed", "done"],
};

const moments = MOMENTS[values.demo]?.filter((name) => name !== "glance" || values.turn);
if (!moments) {
  console.error(`no moments are written down for the demo "${values.demo}": there are ${Object.keys(MOMENTS).join(", ")}`);
  process.exit(1);
}

mkdirSync(values.out, { recursive: true });
const problems = [];
// The full browser, not the headless shell: it draws what a person's browser draws.
const browser = await chromium.launch({ channel: "chromium" });

for (const size of values.size.split(",")) {
  for (const scheme of values.scheme.split(",")) {
    const page = await browser.newPage({ viewport: SIZES[size], deviceScaleFactor: 1, colorScheme: scheme });
    page.on("pageerror", (error) => problems.push(`${size} ${scheme}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`${size} ${scheme}: console: ${message.text()}`);
    });
    const shot = (name) => page.screenshot({ path: join(values.out, `${values.demo}-${size}-${scheme}-${name}.png`) });

    await page.goto(values.url, { waitUntil: "networkidle" });
    await page.selectOption("#source", values.demo);
    if (values.turn) await page.click("#turn-toggle");
    if (values.lab) await page.click("#lab-toggle");
    // A pressed button takes its dress over a moment: the picture waits for it.
    if (values.turn || values.lab) await page.waitForTimeout(350);
    await shot("idle");
    await page.click("#toggle");
    for (const name of moments) {
      try {
        await page.waitForFunction(WHEN[name], null, { timeout: 60_000, polling: 100 });
        await page.waitForTimeout(350);
        await shot(name);
      } catch {
        // The moments come in order: after one that never came, a later one would be a picture of something else.
        problems.push(`${size} ${scheme}: the demo never reached "${name}", so nothing after it was photographed`);
        break;
      }
    }
    await page.close();
  }
}

await browser.close();
writeFileSync(join(values.out, `${values.demo}-problems.json`), JSON.stringify(problems, null, 2));
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`pictures are in ${values.out}`);
}
