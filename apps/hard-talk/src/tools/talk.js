/**
 * Both sides of the conversation, from the SDK's public events, as lines a
 * page can draw. The person's finished turns (`user.turn.ended`) are also kept
 * on their own: they are what the debrief's quotes are checked against.
 */
export function createTalk() {
  /** @type {{who: "you"|"them", text: string, turnId?: string|null, words?: {text: string, atMs: number|null}[]}[]} */
  let lines = [];
  let turns = [];

  const agentLine = (turnId) => lines.findLast((line) => line.who === "them" && line.turnId === turnId);
  const text = (line) => (line.who === "you" ? line.text : line.words.map((w) => w.text).join("").trim());

  const talk = {
    /** `user.transcript`: live words, which `userTurnEnded` replaces. */
    userLive(words) {
      const last = lines.at(-1);
      if (last?.who === "you") last.text = `${last.text} ${words}`.trim();
      else lines.push({ who: "you", text: String(words).trim() });
    },
    /** `user.turn.ended`: the person's turn as the avatar heard it. */
    userTurnEnded(words) {
      const said = String(words ?? "").trim();
      if (said === "") return;
      turns.push(said);
      const from = lines.findLastIndex((line) => line.who === "them") + 1;
      lines.splice(from, lines.length - from, { who: "you", text: said });
    },
    /** `agent.text`: the avatar's words, a few at a time. */
    agentText(turnId, words, atMs = null) {
      const line = agentLine(turnId);
      if (line) line.words.push({ text: words, atMs });
      else lines.push({ who: "them", turnId, words: [{ text: words, atMs }] });
    },
    /** `agent.turn.ended`: drop the words timed after the end, which nobody heard. */
    agentTurnEnded(turnId, atMs) {
      const line = agentLine(turnId);
      if (!line || atMs === null || atMs === undefined) return;
      line.words = line.words.filter((w) => w.atMs === null || w.atMs <= atMs);
      if (line.words.length === 0) lines.splice(lines.indexOf(line), 1);
    },
    lines: () => lines.map((line) => ({ who: line.who, text: text(line) })).filter((line) => line.text !== ""),
    turns: () => [...turns],
    lastFromThem() {
      const line = lines.findLast((one) => one.who === "them");
      return line ? text(line) : "";
    },
    /** A typed turn: a finished turn of the person's, as if heard. */
    typed(words) {
      talk.userTurnEnded(words);
    },
    clear() {
      lines = [];
      turns = [];
    },
  };
  return talk;
}
