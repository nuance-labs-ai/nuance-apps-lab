/**
 * The offline check: plays the scripted rehearsal (`?demo=1`) at phone and
 * desktop sizes, light and dark, and measures what a person would see.
 *
 *   node apps/hard-talk/scripts/check.mjs [--out artifacts/hard-talk/check]
 *
 * Per run it asserts: 0 page errors, 0 sideways scroll, her still in the frame
 * before the call and her video never cropped, Start on the first screen at
 * 44 px or more, no page scroll before the call on a desktop, the debrief drawn
 * with every quote marked as heard, and a PNG result card saved. Across runs it
 * reports tool call -> shown time (p50, p95, n) from the page's own marks.
 * Exits 1 on any failure. No key and no network: the API is never reached.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(APP, "..", "..");
const outArg = process.argv.indexOf("--out");
const OUT = outArg > -1 ? process.argv[outArg + 1] : join(ROOT, "artifacts", "hard-talk", "check");

const SIZES = [
  ["phone", 390, 844],
  ["desktop", 1440, 900],
];
const SCHEMES = ["light", "dark"];

function freePort() {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function serve(port) {
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: APP,
    env: { ...process.env, PORT: String(port), NUANCE_API_KEY: "" },
    stdio: "ignore",
  });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const ok = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok).catch(() => false);
    if (ok) return child;
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error("the server did not come up; run `npx vite build` in apps/hard-talk first");
}

const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

async function run(browser, port, [name, width, height], scheme) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route(/nuancelabs\.ai|livekit/, (route) => route.abort());

  await page.goto(`http://127.0.0.1:${port}/?demo=1&step=250`, { waitUntil: "networkidle" });
  // The first screen: her still in the frame, her video never cropped, Start in reach.
  const first = await page.evaluate(() => {
    const still = document.querySelector("#still");
    const button = document.querySelector("#toggle").getBoundingClientRect();
    return {
      still: Boolean(still?.complete && still.naturalWidth > 0 && getComputedStyle(still).opacity === "1"),
      fit: getComputedStyle(document.querySelector("#video")).objectFit,
      button: { top: Math.round(button.top), bottom: Math.round(button.bottom), height: Math.round(button.height) },
      viewH: window.innerHeight,
      scrollH: document.scrollingElement.scrollHeight,
    };
  });
  const label = `${name}-${scheme}`;
  await page.screenshot({ path: join(OUT, `${label}-picker.png`) });
  await page.click("#toggle");
  await page.waitForSelector("#beats li:nth-child(3)", { timeout: 15_000 });
  await page.screenshot({ path: join(OUT, `${label}-scene.png`) });
  await page.waitForSelector("#debrief:not([hidden])", { timeout: 15_000 });
  // "Run it again": the next mood brings the meter back over the debrief.
  await page.waitForSelector("#scene:not([hidden])", { timeout: 15_000 });
  const secondRun = await page.evaluate(() => document.querySelector("#debrief").hidden);
  await page.click("#toggle");
  await page.waitForSelector("#debrief:not([hidden])", { timeout: 5_000 });
  // Picking another scenario after the rehearsal must not relabel the card.
  await page.click("#pick-refund");
  const download = page.waitForEvent("download", { timeout: 10_000 });
  await page.click("#share-btn");
  const file = await download;
  await file.saveAs(join(OUT, `${label}-card.png`));
  await page.locator("#debrief").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, `${label}-debrief.png`), fullPage: name === "phone" });

  const seen = await page.evaluate(() => ({
    scrollW: document.scrollingElement.scrollWidth,
    viewW: window.innerWidth,
    marks: globalThis.__toolMarks,
    heard: [...document.querySelectorAll("#debrief .quote.heard")].length,
    quotes: [...document.querySelectorAll("#debrief .quote")].length,
    card: globalThis.__shareCard ?? 0,
    shared: globalThis.__lastShare ?? null,
  }));

  // Leaving the line: a 3 s queue, left after 0.5 s, must stay left.
  await page.goto(`http://127.0.0.1:${port}/?demo=1&step=250&wait=3000`, { waitUntil: "networkidle" });
  await page.click("#toggle");
  await page.waitForTimeout(500);
  await page.click("#toggle");
  await page.waitForTimeout(3500);
  const left = await page.evaluate(() => ({
    state: document.querySelector("#toggle").dataset.state,
    status: document.querySelector("#status").textContent,
  }));

  // Leave the line, then start again at once: only the new call may connect.
  await page.goto(`http://127.0.0.1:${port}/?demo=1&step=250&wait=1500`, { waitUntil: "networkidle" });
  await page.click("#toggle");
  await page.waitForTimeout(300);
  await page.click("#toggle");
  await page.waitForTimeout(300);
  await page.click("#toggle");
  await page.waitForTimeout(2500);
  const restarted = await page.evaluate(() => globalThis.__demoLive ?? 0);

  // The server ends the session while it is still in line: the page goes idle and says why.
  await page.goto(`http://127.0.0.1:${port}/?demo=1&step=250&wait=1500&endq=500`, { waitUntil: "networkidle" });
  await page.click("#toggle");
  await page.waitForTimeout(2500);
  const endedQueued = await page.evaluate(() => ({
    state: document.querySelector("#toggle").dataset.state,
    status: document.querySelector("#status").textContent,
    live: globalThis.__demoLive ?? 0,
  }));
  await context.close();

  const failures = [];
  if (errors.length > 0) failures.push(`page errors: ${errors.join(" | ")}`);
  if (seen.scrollW > seen.viewW + 1) failures.push(`sideways scroll: ${seen.scrollW} in ${seen.viewW}`);
  if (seen.quotes === 0 || seen.heard !== seen.quotes) failures.push(`quotes heard ${seen.heard} of ${seen.quotes}`);
  if (seen.card < 10_000) failures.push(`result card is ${seen.card} chars of PNG data`);
  if (!secondRun) failures.push("a mood after the debrief did not bring the meter back");
  if (seen.shared?.scenario !== "raise") failures.push(`the card was relabelled: ${JSON.stringify(seen.shared)}`);
  if (left.state !== "idle" || !left.status.startsWith("Cancelled.")) failures.push(`leaving the line: ${JSON.stringify(left)}`);
  if (!first.still) failures.push("before the call her still is not showing: the frame is an empty box");
  if (first.fit === "cover") failures.push("her video is set to object-fit: cover, which crops the notice that she is an AI");
  if (first.button.height < 44 || first.button.bottom > first.viewH) {
    failures.push(`Start is not on the first screen at 44 px or more: ${JSON.stringify(first.button)} in ${first.viewH}`);
  }
  if (name === "desktop" && first.scrollH > first.viewH + 1) failures.push(`the page scrolls before the call: ${first.scrollH} in ${first.viewH}`);
  if (restarted !== 1) failures.push(`after leaving and starting again, ${restarted} calls are connected (want 1)`);
  if (endedQueued.state !== "idle" || endedQueued.live !== 0 || !/could not start/.test(endedQueued.status)) {
    failures.push(`ended while queued: ${JSON.stringify(endedQueued)}`);
  }
  return { label, errors: errors.length, sideways: seen.scrollW - seen.viewW, marks: seen.marks, heard: seen.heard, quotes: seen.quotes, failures };
}

await mkdir(OUT, { recursive: true });
const port = await freePort();
const server = await serve(port);
const browser = await chromium.launch();
const results = [];
try {
  for (const size of SIZES) for (const scheme of SCHEMES) results.push(await run(browser, port, size, scheme));
} finally {
  await browser.close();
  server.kill();
}

const ms = results.flatMap((one) => one.marks.map((mark) => mark.ms));
const speed = { n: ms.length, p50: quantile(ms, 0.5), p95: quantile(ms, 0.95), max: Math.max(...ms) };
const failures = results.flatMap((one) => one.failures.map((why) => `${one.label}: ${why}`));
if (speed.n < 5 || speed.p50 > 1000) failures.push(`speed: p50 ${speed.p50} ms over n ${speed.n}`);
const report = { speed, runs: results.map(({ marks, ...rest }) => rest), failures };
await writeFile(join(OUT, "check.json"), JSON.stringify(report, null, 2));
for (const one of results) {
  console.log(`${one.failures.length ? "FAIL" : "PASS"}  ${one.label}: errors ${one.errors}, sideways ${one.sideways}px, quotes heard ${one.heard}/${one.quotes}`);
}
console.log(`speed: tool call -> shown p50 ${speed.p50} ms, p95 ${speed.p95} ms, n ${speed.n}`);
for (const why of failures) console.log(`  ${why}`);
process.exit(failures.length ? 1 : 0);
