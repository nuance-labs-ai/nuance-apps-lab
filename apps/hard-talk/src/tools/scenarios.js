/**
 * The rehearsals on offer: data only. The server builds the prompt from these,
 * and the page draws the picker from them. A scenario not listed here cannot
 * be asked for: the token route looks the id up and refuses anything else.
 */
export const SCENARIOS = Object.freeze({
  raise: Object.freeze({
    id: "raise",
    title: "Ask for a raise",
    blurb: "You have done the work. Now ask for the money.",
    other: "Dana",
    plate: "your manager",
    role: "Dana, the person's manager at a mid-size company",
    situation:
      "The person asked for fifteen minutes to talk about their pay. They have been in the role two years " +
      "and recently took on a second team's work.",
    objections: [
      "the budget for this year is already set",
      "everyone on the team would like more",
      "asks what specifically has changed in their role",
      "offers to revisit it at the next review cycle",
    ],
    win: "a concrete number or a dated follow-up meeting",
  }),
  refund: Object.freeze({
    id: "refund",
    title: "Return a faulty item",
    blurb: "It broke in week five. The policy says thirty days.",
    other: "Sam",
    plate: "returns desk",
    role: "Sam, who works the returns desk at an electronics shop",
    situation:
      "The person bought headphones five weeks ago. The left side stopped working. The receipt says returns " +
      "within 30 days.",
    objections: [
      "the 30-day return window has passed",
      "store credit is the most Sam can usually offer",
      "asks whether the item was dropped or damaged",
      "says a manager is busy right now",
    ],
    win: "a refund, a replacement, or a manager called over",
  }),
  "say-no": Object.freeze({
    id: "say-no",
    title: "Say no to a friend",
    blurb: "They need a favour. You cannot do it this time.",
    other: "Riley",
    plate: "your old friend",
    role: "Riley, the person's close friend of many years",
    situation:
      "Riley is asking the person to lend them 500 dollars, again. The last loan was paid back late. " +
      "The person has decided to say no.",
    objections: [
      "reminds them of a time Riley helped them out",
      "says it is only until the end of the month",
      "asks why they are being like this",
      "goes quiet and sounds hurt",
    ],
    win: "a clear no that stays kind, without a vague maybe",
  }),
  feedback: Object.freeze({
    id: "feedback",
    title: "Give hard feedback",
    blurb: "A teammate keeps missing deadlines. Time to say so.",
    other: "Jordan",
    plate: "your teammate",
    role: "Jordan, the person's teammate on a small project team",
    situation:
      "Jordan has missed the last three handoff deadlines, and the person has had to stay late to cover. " +
      "They asked Jordan for a quick chat.",
    objections: [
      "says the deadlines were unrealistic to begin with",
      "points out the person was late once too",
      "says they have a lot going on at home",
      "asks why this was not raised sooner",
    ],
    win: "an agreed next step, such as a check-in date or a new handoff plan",
  }),
});

export const LEVELS = Object.freeze({
  gentle: Object.freeze({
    id: "gentle",
    title: "Gentle",
    blurb: "Open to a good case, and gives ground when you make one.",
    how:
      "Be reasonable and fairly open. Raise one or two of the objections, then give ground when they make " +
      "a clear, specific case.",
  }),
  tough: Object.freeze({
    id: "tough",
    title: "Tough",
    blurb: "Hard to move, and comes back to whatever you brush past.",
    how:
      "Be realistic but hard to move. Use most of the objections, one at a time, and come back to one they " +
      "brushed past. Give ground only after they stay calm, give a reason, and make a specific ask more than once.",
  }),
});

/** Every mood the other person can be in, calmest first. The meter reads this order. */
export const MOODS = Object.freeze(["open", "calm", "guarded", "annoyed", "defensive", "softening", "convinced"]);

export const DEFAULT_SCENARIO = "raise";
export const DEFAULT_LEVEL = "gentle";

/** The scenario and level a request names, or null when either is not on the lists above. */
export function pickRehearsal(scenario, level) {
  const s = typeof scenario === "string" && Object.hasOwn(SCENARIOS, scenario) ? SCENARIOS[scenario] : null;
  const l = typeof level === "string" && Object.hasOwn(LEVELS, level) ? LEVELS[level] : null;
  if (!s || !l) return null;
  return { scenario: s, level: l };
}
