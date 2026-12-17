/**
 * Measures the remark reader on remarks labeled by hand: how many it reads as
 * a careful listener would, by kind, and which it misses.
 *
 *   node scripts/remarks.mjs <remarks.json> [--misses]
 *
 * The file holds {remarks: [{text, kind, all?}], replies: [{text, back, stop, asks}]}.
 * "stop" and "stop?" count as one kind: they differ only in how sure the reader is.
 * A stop labeled with `all` says whether it gives the whole of the work up: those are
 * counted against what the reader says of the same.
 */
import { readFileSync } from "node:fs";

import { readRemark, readReply } from "../src/attention/lexicon.js";

const [file, flag] = process.argv.slice(2);
const { remarks, replies = [] } = JSON.parse(readFileSync(file, "utf8"));
const same = (kind) => (kind === "stop?" ? "stop" : kind);
const by = new Map();
const misses = [];
let right = 0;
for (const { text, kind } of remarks) {
  const got = readRemark(text).kind;
  const ok = same(got) === same(kind);
  const tally = by.get(same(kind)) ?? { right: 0, all: 0 };
  tally.all += 1;
  tally.right += ok ? 1 : 0;
  by.set(same(kind), tally);
  right += ok ? 1 : 0;
  if (!ok) misses.push(`${kind.padEnd(8)} read ${got.padEnd(8)} | ${text}`);
}
console.log(`remarks: ${right} of ${remarks.length} (${((100 * right) / remarks.length).toFixed(1)}%)`);
console.log([...by].map(([kind, tally]) => `${kind} ${tally.right}/${tally.all}`).join("  "));
let fine = 0;
const wrong = [];
for (const reply of replies) {
  const got = readReply(reply.text);
  const ok = got.back === Boolean(reply.back) && got.stop === Boolean(reply.stop) && got.asks === Boolean(reply.asks);
  fine += ok ? 1 : 0;
  if (!ok) wrong.push(`want back=${Boolean(reply.back)} stop=${Boolean(reply.stop)} asks=${Boolean(reply.asks)}, read back=${got.back} stop=${got.stop} asks=${got.asks} | ${reply.text}`);
}
if (replies.length) console.log(`replies: ${fine} of ${replies.length}`);
// Of the stops the reader took for stops: does it say, as the label does, whether the whole work is given up?
const given = remarks.filter((remark) => same(remark.kind) === "stop" && typeof remark.all === "boolean" && same(readRemark(remark.text).kind) === "stop");
if (given.length) {
  const agree = given.filter((remark) => readRemark(remark.text).abandon === remark.all);
  const whole = given.filter((remark) => remark.all);
  console.log(
    `giving the work up, among stops read as stops: ${agree.length} of ${given.length} named right ` +
      `(${whole.filter((remark) => readRemark(remark.text).abandon).length} of ${whole.length} that give it up, ` +
      `${given.filter((remark) => !remark.all && !readRemark(remark.text).abandon).length} of ${given.length - whole.length} that only pause)`,
  );
  if (flag === "--misses") for (const remark of given) if (readRemark(remark.text).abandon !== remark.all) misses.push(`all=${remark.all} read ${readRemark(remark.text).abandon} | ${remark.text}`);
}
if (flag === "--misses") console.log(`\n${misses.join("\n")}\n\n${wrong.join("\n")}`);
