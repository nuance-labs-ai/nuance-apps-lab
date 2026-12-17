/**
 * Scores the attention model against the labeled timelines.
 *
 *   node scripts/score.mjs            every timeline, one line each
 *   node scripts/score.mjs <id>       one timeline: its flips and misses, with the signals around each
 *   node scripts/score.mjs --set name=value …   with some thresholds changed
 *   node scripts/score.mjs --sets holdout-everyday,holdout-messy   only some sets
 */
import { readFileSync } from "node:fs";

import { grade, replay } from "../src/attention/replay.js";
import { fault } from "../src/signals/signals.js";
import { settingsFrom } from "../src/attention/thresholds.js";

const args = process.argv.slice(2);
const given = {};
let only = null;
let sets = [
  "common", "adversarial", "holdout-everyday", "holdout-messy", "holdout2-workday", "holdout2-turns", "holdout3-people", "holdout3-moments",
  "holdout4-sessions", "holdout4-rooms", "holdout5-pauses", "holdout5-newcomers",
];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--set") {
    const [name, value] = args[(i += 1)].split("=");
    given[name] = Number(value);
  } else if (args[i] === "--sets") {
    sets = args[(i += 1)].split(",");
  } else only = args[i];
}
const settings = settingsFrom(given);
let pass = 0;
let total = 0;
let missMs = 0;
for (const set of sets) {
  const { scenarios } = JSON.parse(readFileSync(new URL(`../src/attention/scenarios/${set}.json`, import.meta.url), "utf8"));
  for (const scenario of scenarios) {
    if (only && scenario.id !== only) continue;
    const wrong = scenario.signals.map(fault).filter(Boolean);
    const trace = replay(scenario.signals, settings, { end: scenario.end });
    const result = grade(trace, scenario);
    total += 1;
    pass += result.ok ? 1 : 0;
    missMs += result.missMs;
    const mark = result.ok ? "ok  " : "MISS";
    console.log(`${mark} ${set.replace("holdout-", "h-").slice(0, 5).padEnd(5)} ${scenario.id.padEnd(46)} flips ${result.flips}/${result.maxFlips}  miss ${String(result.missMs).padStart(6)} ms${wrong.length ? `  (${wrong.length} bad signals: ${wrong[0]})` : ""}`);
    if (only) {
      console.log(`\n${scenario.title}\n${scenario.why}\n`);
      console.log("expect:", scenario.expect.map((span) => `${span.pose} ${span.from}-${span.to}`).join(" | "));
      console.log("flips: ", trace.flips.map((flip) => `${flip.to}@${flip.t} (${flip.why})`).join("\n        "));
      for (const miss of result.misses) {
        console.log(`\nmiss: wanted ${miss.wanted} during ${miss.from}-${miss.to}${miss.note ? `  note: ${miss.note}` : ""}`);
        for (const signal of scenario.signals) {
          if (signal.t < miss.from - 6000 || signal.t > miss.to + 1500) continue;
          const { t, type, ...rest } = signal;
          console.log(`   ${String(t).padStart(6)} ${type.padEnd(18)} ${Object.keys(rest).length ? JSON.stringify(rest) : ""}`);
        }
      }
    }
  }
}
if (!only) console.log(`\n${pass}/${total} timelines pass; ${missMs} ms in the wrong pose in all`);
