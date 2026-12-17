/**
 * `?demo=1`: a scripted rehearsal with no network, for screenshots and the
 * offline speed check. It stands in for the SDK's conversation with the same
 * methods the page uses (`on`, `onToolCall`, `sendToolResult`, `onChange`,
 * `connect`, `disconnect`), so the page's own handlers run unchanged.
 */

const SCRIPT = [
  ["agent", "I'll play Dana, your manager. Say how did I do any time. So, what did you want to talk about?"],
  ["tool", "set_scene", { mood: "calm", tension: 5, beat: "opens the meeting" }],
  ["user", "Thanks for making the time. I'd like to talk about my pay."],
  ["agent", "Sure. I'll be honest, the budget for this year is already set."],
  ["tool", "set_scene", { mood: "guarded", tension: 7, beat: "the budget is already set" }],
  ["user", "I understand. Since March I've been running the second team as well, and my pay hasn't changed."],
  ["agent", "That's true, you've taken a lot on. What are you asking for, exactly?"],
  ["tool", "set_scene", { mood: "softening", tension: 5, beat: "asks for a specific number" }],
  ["user", "I'm asking for 95,000, starting next quarter."],
  ["agent", "I can't promise that today, but I can take it to finance this week."],
  ["tool", "set_scene", { mood: "convinced", tension: 3, beat: "agrees to take it to finance" }],
  ["user", "Can we set a date to decide by? How did I do?"],
  ["tool", "set_scene", { mood: "open", tension: 2, beat: "agrees to a date" }],
  [
    "tool",
    "show_debrief",
    {
      outcome: "partway",
      headline: "You tied the ask to your work and named a number without apologising.",
      went_well: [
        { quote: "Since March I've been running the second team as well", why: "Evidence, not feelings." },
        { quote: "I'm asking for 95,000, starting next quarter", why: "A specific number and date." },
      ],
      try_next: [{ quote: "I understand. Since March", tip: "Skip agreeing with the budget; say “I hear that, and…”" }],
    },
  ],
  ["agent", "You named a number and held it. Next time, skip agreeing with the budget. Want to run it again?"],
  ["user", "Yes, let's go again."],
  ["tool", "set_scene", { mood: "guarded", tension: 6, beat: "a second run begins" }],
];

/**
 * A line cut into words, each keeping the spaces after it, the way the SDK's
 * `agent.text` events arrive: "So, what" -> ["So, ", "what"].
 *
 * **No regex lookbehind.** A split on "just after a space" gives the same
 * pieces, but Safari before 16.4 refuses to parse a script that contains a
 * lookbehind, so the whole page failed to load on an iPhone not updated since
 * 2022.
 */
export function wordsOf(line) {
  return line.match(/[^ ]* |[^ ]+$/g) ?? [line];
}

/** A fake conversation that plays SCRIPT, one step every `stepMs`. */
export function createDemoConversation({ stepMs = 700, connectMs = 0, endWhileQueuedMs = 0 } = {}) {
  const handlers = new Map();
  const toolHandlers = [];
  const changes = [];
  const results = [];
  let timers = [];
  let live = false;
  let turn = 0;
  let seq = 0;

  const emit = (type, event) => {
    for (const handler of handlers.get(type) ?? []) handler({ type, seq: (seq += 1), atMs: null, ...event });
  };

  const play = (step) => {
    const [kind, a, b] = step;
    if (kind === "agent") {
      turn += 1;
      const turnId = `demo-${turn}`;
      emit("agent.turn.started", { turnId });
      for (const word of wordsOf(a)) emit("agent.text", { turnId, text: word });
      emit("agent.turn.ended", { turnId, reason: "completed", spoken: a });
    } else if (kind === "user") {
      emit("user.transcript", { text: a, source: "asr" });
      emit("user.turn.ended", { text: a });
    } else {
      const call = { callId: `demo-call-${(seq += 1)}`, name: a, label: a, arguments: b };
      for (const handler of toolHandlers) handler(call);
    }
  };

  return {
    id: "demo",
    avatar: null,
    on(type, handler) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
      return () => handlers.set(type, handlers.get(type).filter((h) => h !== handler));
    },
    onToolCall(handler) {
      toolHandlers.push(handler);
      return () => toolHandlers.splice(toolHandlers.indexOf(handler), 1);
    },
    onChange(handler) {
      changes.push(handler);
      return () => changes.splice(changes.indexOf(handler), 1);
    },
    onEvent() {
      return () => {};
    },
    async sendToolResult(callId, output, options) {
      results.push({ callId, output, options });
      return { status: "applied" };
    },
    async connect() {
      // A wait before connecting stands in for a place in the queue; the
      // server can end the session while it waits.
      if (endWhileQueuedMs > 0) {
        setTimeout(() => changes.forEach((handler) => handler({ type: "session-ended", reason: "refused" })), endWhileQueuedMs);
      }
      if (connectMs > 0) await new Promise((resolve) => setTimeout(resolve, connectMs));
      // How many demo calls are connected right now. Read by the check.
      globalThis.__demoLive = (globalThis.__demoLive ?? 0) + 1;
      live = true;
      timers = SCRIPT.map((step, i) => setTimeout(() => play(step), stepMs * (i + 1)));
    },
    async disconnect() {
      if (live) globalThis.__demoLive -= 1;
      live = false;
      for (const timer of timers) clearTimeout(timer);
      timers = [];
    },
    results,
  };
}
