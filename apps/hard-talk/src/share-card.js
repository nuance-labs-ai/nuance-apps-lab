/**
 * The result card: drawn on a canvas in the page and saved as a PNG. Nothing
 * goes to a server. It carries the scenario, the outcome and the mood path;
 * Her headline and the person's own words only when they tick the box.
 * It looks like the page, in Cupertino 7: a white card on an olive field,
 * thin Helvetica, the meter's colours for the path.
 */
import { LEVELS, PERSONA, SCENARIOS } from "./tools/index.js";

import { OUTCOME_WORDS } from "./view.js";

/** The headline on a card that carries nothing the person said; the pill above it already says how it went. */
const PLAIN = Object.freeze({
  got_it: "Said the hard thing out loud, and got what I came for.",
  partway: "Said the hard thing out loud, before it counted.",
  not_yet: "Said the hard thing out loud. Next run gets further.",
});

/** Where the card says to practise: this page's own address, unless it is a machine's own. */
function practiseAt() {
  const host = globalThis.location?.host ?? "";
  return host === "" || /^(localhost|127\.|\[::1\]|0\.0\.0\.0)|\.(local|localhost|test)(:|$)/.test(host) ? null : host;
}

const W = 1080;
const H = 1350;
/** The card, and the inset of everything on it. */
const CARD = { x: 80, y: 80, w: W - 160, h: H - 160, r: 64 };
const X = CARD.x + 64;
const RIGHT = CARD.x + CARD.w - 64;
/* The page's Cupertino 7 light values (theme.css), as a canvas needs them: literals, since a saved picture has no stylesheet. */
const COLORS = {
  field: "#56671a",
  card: "#ffffff",
  ink: "#000000",
  grey: "#6c6c63",
  faint: "rgba(0, 0, 0, 0.1)",
  accent: "#56671a",
  accentText: "#4f5f16",
  markArc: "#e4ebc4",
  markHead: "#ffffff",
  agree: "#2f9e46",
  mid: "#cc9f00",
  push: "#ff9500",
};
/* Each outcome's tinted fill (its system colour over white) and deep ink. */
const OUTCOME_COLORS = {
  got_it: { bg: "#e4f9e8", ink: "#1e7f36" },
  partway: { bg: "#fffad6", ink: "#8f6a00" },
  not_yet: { bg: "#fff1db", ink: "#8f5600" },
};
const UI = '"Helvetica Neue", Helvetica, "Hanken Grotesk", Arial, sans-serif';

/** A squircle: superellipse corners, the same continuous curve as the page's cards. */
function squircle(ctx, x, y, w, h, r) {
  const corner = (cx, cy, from) => {
    for (let i = 0; i <= 24; i += 1) {
      const t = from + (i / 24) * (Math.PI / 2);
      const c = Math.cos(t);
      const s = Math.sin(t);
      ctx.lineTo(cx + r * Math.sign(c) * Math.abs(c) ** 0.4, cy + r * Math.sign(s) * Math.abs(s) ** 0.4);
    }
  };
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  corner(x + w - r, y + r, -Math.PI / 2);
  corner(x + w - r, y + h - r, 0);
  corner(x + r, y + h - r, Math.PI / 2);
  corner(x + r, y + r, Math.PI);
  ctx.closePath();
}

/** Words in two tones, wrapped to `width`: runs of {text, color} in, lines of {word, color} out. */
function wrapRuns(ctx, runs, width) {
  const space = ctx.measureText(" ").width;
  const lines = [];
  let line = [];
  let used = 0;
  for (const { text, color } of runs) {
    for (const word of String(text).split(/\s+/).filter(Boolean)) {
      const wide = ctx.measureText(word).width;
      const next = line.length > 0 ? used + space + wide : wide;
      if (next > width && line.length > 0) {
        lines.push(line);
        line = [{ word, color }];
        used = wide;
      } else {
        line.push({ word, color });
        used = next;
      }
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

/** Wrapped as `wrapRuns` does, then as narrow as the same number of lines allows: no word left alone on the last. */
function balancedRuns(ctx, runs, width) {
  const lines = wrapRuns(ctx, runs, width);
  if (lines.length < 2) return lines;
  let low = width * 0.5;
  let high = width;
  for (let i = 0; i < 12; i += 1) {
    const mid = (low + high) / 2;
    if (wrapRuns(ctx, runs, mid).length <= lines.length) high = mid;
    else low = mid;
  }
  return wrapRuns(ctx, runs, high);
}

function drawRuns(ctx, line, x, y) {
  const space = ctx.measureText(" ").width;
  let at = x;
  for (const { word, color } of line) {
    ctx.fillStyle = color;
    ctx.fillText(word, at, y);
    at += ctx.measureText(word).width + space;
  }
}

/** The app's mark, as in the page's header: a squircle, the push-back arc, a head. */
function drawMark(ctx, x, y, size) {
  const k = size / 32;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.fillStyle = COLORS.accent;
  squircle(ctx, 0, 0, 32, 32, 12);
  ctx.fill();
  ctx.strokeStyle = COLORS.markArc;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(7, 22);
  ctx.bezierCurveTo(10, 14, 22, 14, 25, 22);
  ctx.stroke();
  ctx.fillStyle = COLORS.markHead;
  ctx.beginPath();
  ctx.arc(16, 11, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** How hard they pushed back, turn by turn: tension 0 (agrees) at the bottom, 10 (flat no) at the top. */
function drawPath(ctx, points, { top, height, other }) {
  ctx.fillStyle = COLORS.grey;
  ctx.font = `400 26px ${UI}`;
  ctx.textAlign = "left";
  ctx.fillText(`How hard ${other} pushed back`, X, top - 40);

  ctx.strokeStyle = COLORS.faint;
  ctx.lineWidth = 2;
  for (const at of [0, 0.5, 1]) {
    const y = Math.round(top + at * height) + 0.5;
    ctx.beginPath();
    ctx.moveTo(X, y);
    ctx.lineTo(RIGHT, y);
    ctx.stroke();
  }
  ctx.font = `400 21px ${UI}`;
  ctx.textAlign = "right";
  ctx.fillText("Flat no", RIGHT, top - 12);
  ctx.fillText("Agrees", RIGHT, top + height + 32);
  ctx.textAlign = "left";

  const xy = points.map((one, i) => [
    points.length > 1 ? X + (i * (RIGHT - X)) / (points.length - 1) : (X + RIGHT) / 2,
    top + height - (Math.max(0, Math.min(10, one.tension)) / 10) * height,
  ]);
  if (xy.length > 1) {
    const heat = ctx.createLinearGradient(0, top + height, 0, top);
    heat.addColorStop(0, COLORS.agree);
    heat.addColorStop(0.5, COLORS.mid);
    heat.addColorStop(1, COLORS.push);
    ctx.strokeStyle = heat;
    ctx.lineWidth = 7;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    xy.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }
  for (const [x, y] of xy) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(28, 28, 30, 0.18)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{scenario: string, level: string, card: object, moods: {tension: number}[], quote: string|null, personal?: boolean}} result
 *   `personal` puts her own headline on the card; `quote` is one of their own lines.
 */
export async function drawShareCard(canvas, { scenario, level, card, moods, quote, personal = false }) {
  const ctx = canvas.getContext("2d");
  const s = SCENARIOS[scenario];
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // The olive field, and the white card on it: flat, as the system draws a card.
  ctx.fillStyle = COLORS.field;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = COLORS.card;
  squircle(ctx, CARD.x, CARD.y, CARD.w, CARD.h, CARD.r);
  ctx.fill();

  drawMark(ctx, X, CARD.y + 64, 52);
  ctx.fillStyle = COLORS.ink;
  ctx.font = `500 48px ${UI}`;
  ctx.fillText("Rehearse", X + 70, CARD.y + 106);

  ctx.fillStyle = COLORS.grey;
  ctx.font = `500 24px ${UI}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
  ctx.fillText(`${s.title} · ${LEVELS[level].title}`.toUpperCase(), X, CARD.y + 200);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  const outcome = OUTCOME_WORDS[card.outcome];
  const tone = OUTCOME_COLORS[card.outcome] ?? OUTCOME_COLORS.not_yet;
  ctx.font = `500 32px ${UI}`;
  const pill = ctx.measureText(outcome).width + 52;
  ctx.fillStyle = tone.bg;
  ctx.beginPath();
  ctx.roundRect(X, CARD.y + 232, pill, 62, 31);
  ctx.fill();
  ctx.fillStyle = tone.ink;
  ctx.fillText(outcome, X + 26, CARD.y + 274);

  // Her headline can restate what they said (a salary, a name), so it is
  // on the card only when they choose; otherwise a fixed line per outcome,
  // in two tones: the point in ink, the rest in grey.
  const runs = personal
    ? [{ text: card.headline, color: COLORS.ink }]
    : (() => {
        const line = PLAIN[card.outcome];
        const cut = line.search(/[,.] /) + 1;
        return [
          { text: line.slice(0, cut), color: COLORS.ink },
          { text: line.slice(cut), color: COLORS.grey },
        ];
      })();
  // The headline at the largest size that keeps it to four lines; past that, its fourth line ends in "…".
  const width = RIGHT - X;
  let size = 62;
  let lines = [];
  for (size of [62, 56, 50]) {
    ctx.font = `300 ${size}px ${UI}`;
    lines = balancedRuns(ctx, runs, width);
    if (lines.length <= 4) break;
  }
  if (lines.length > 4) lines = [...lines.slice(0, 3), clip(ctx, lines[3], width)];
  const leading = Math.round(size * 1.19);
  ctx.font = `italic 300 38px ${UI}`;
  const quoted = quote ? balancedRuns(ctx, [{ text: `“${quote}”`, color: COLORS.ink }], width) : [];
  const quoteLines = quoted.length > 2 ? [quoted[0], clip(ctx, quoted[1], width)] : quoted;

  // Between the pill and the footer, the blocks share the room: even gaps, and the group centred when they
  // need less, so a short card has no empty band.
  const blocks = [
    { height: lines.length * leading, draw: (top) => {
      ctx.font = `300 ${size}px ${UI}`;
      lines.forEach((line, i) => drawRuns(ctx, line, X, top + size + i * leading - Math.round(size * 0.2)));
    } },
    { height: 240, draw: (top) => drawPath(ctx, moods.length > 0 ? moods : [{ tension: 5 }], { top: top + 40, height: 160, other: s.other }) },
    ...(quoteLines.length > 0 ? [{ height: quoteLines.length * 50, draw: (top) => {
      ctx.font = `italic 300 38px ${UI}`;
      quoteLines.forEach((line, i) => drawRuns(ctx, line, X, top + 38 + i * 50));
    } }] : []),
  ];
  const host = practiseAt();
  const footer = CARD.y + CARD.h - (host ? 150 : 110);
  const from = CARD.y + 330;
  const room = footer - 40 - from;
  const used = blocks.reduce((sum, block) => sum + block.height, 0);
  const gap = Math.max(56, Math.min(120, (room - used) / blocks.length));
  let top = from + Math.max(0, (room - used - gap * (blocks.length - 1)) / 2);
  for (const block of blocks) {
    block.draw(top);
    top += block.height + gap;
  }

  ctx.fillStyle = COLORS.faint;
  ctx.fillRect(X, footer, width, 2);
  ctx.fillStyle = COLORS.grey;
  ctx.font = `400 24px ${UI}`;
  ctx.fillText(`Practised out loud with ${PERSONA.name}, an AI rehearsal partner`, X, footer + 52);
  if (host) {
    ctx.fillStyle = COLORS.accentText;
    ctx.font = `500 24px ${UI}`;
    ctx.fillText(`Practise yours at ${host}`, X, footer + 90);
  }
}

/** A line of words cut to `width` with "…" at its end. */
function clip(ctx, line, width) {
  const space = ctx.measureText(" ").width;
  const ellipsis = ctx.measureText("…").width;
  const kept = [];
  let used = 0;
  for (const piece of line) {
    const wide = ctx.measureText(piece.word).width + (kept.length > 0 ? space : 0);
    if (used + wide + ellipsis > width) break;
    kept.push({ ...piece });
    used += wide;
  }
  if (kept.length === 0) return [{ word: "…", color: line[0]?.color ?? COLORS.ink }];
  const last = kept.at(-1);
  last.word = `${last.word.replace(/[,;:.!?]+$/, "")}…`;
  return kept;
}

/** Save through a download link: on a computer it lands in Downloads. */
function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

/** A phone's share sheet takes files: there "Save Image" puts the card in Photos, where a download lands in Files. */
const shareSheet = () => typeof navigator.share === "function" && globalThis.matchMedia?.("(pointer: coarse)").matches === true;

/**
 * Save the canvas as a PNG: through the share sheet on a phone, else a download.
 *
 * @returns {Promise<boolean>} whether it was saved or shared (false when the person closed the sheet)
 */
export function saveCard(canvas, scenario) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return resolve(false);
      const name = `rehearse-${scenario}.png`;
      if (shareSheet()) {
        const file = new File([blob], name, { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: "My Rehearse card" });
            return resolve(true);
          } catch (error) {
            // Closing the sheet is a choice, not a failure; anything else falls back to a download.
            if (error?.name === "AbortError") return resolve(false);
          }
        }
      }
      download(blob, name);
      resolve(true);
    }, "image/png");
  });
}
