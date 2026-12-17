/**
 * The attention model's numbers, each with a name, a range and what the
 * person feels when it moves. The lab draws a slider for each; the model
 * reads them and nothing else.
 */

/**
 * @typedef {object} Threshold
 * @property {string} name the key the model reads
 * @property {"turning" | "talk" | "stops" | "hands" | "resuming" | "glance"} group
 * @property {string} label
 * @property {"ms" | "share" | "count" | "pull"} unit
 * @property {number} value the default
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {string} effect what raising it does, as the person feels it
 */

/** @type {readonly Threshold[]} */
export const THRESHOLDS = Object.freeze([
  // --- Turning to the work and back from it ---------------------------------
  { name: "turnAfterLineMs", group: "turning", label: "Turn to the work after her hand-off line", unit: "ms", value: 500, min: 0, max: 2500, step: 50,
    effect: "She waits a longer beat after \"On it\" before the stage folds back, so a quick \"no, wait\" can still catch her." },
  { name: "turnDelayMs", group: "turning", label: "Turn after a hand-off with no line", unit: "ms", value: 1000, min: 0, max: 3000, step: 50,
    effect: "When she hands off without a word, the stage waits longer before it folds back." },
  { name: "stepWaitMs", group: "turning", label: "Wait for the first tool call for", unit: "ms", value: 600, min: 0, max: 8000, step: 100,
    effect: "A task that touches nothing on the canvas is given longer to end before the stage folds back for it." },
  { name: "turnMaxMs", group: "turning", label: "Turn anyway after", unit: "ms", value: 2500, min: 500, max: 8000, step: 100,
    effect: "A long hand-off line holds the stage flat longer while the work has already begun." },
  { name: "turnWorkMs", group: "turning", label: "In a live call, turn for drawing of at least", unit: "ms", value: 1300, min: 0, max: 8000, step: 100,
    effect: "A change that takes less than this to draw is made with the stage as it is. She turns to the canvas only for work that lasts longer." },
  { name: "hearOutMs", group: "turning", label: "After a hand-off, hear you out for", unit: "ms", value: 2000, min: 0, max: 8000, step: 100,
    effect: "If you start speaking as she turns to the work, the stage stays with you longer before it folds back anyway. Words about the work never hold it." },
  { name: "presentDelayMs", group: "turning", label: "Turn back into her report after", unit: "ms", value: 1300, min: 0, max: 3000, step: 50,
    effect: "The stage waits longer into her report before it comes back to you. A one-line bridge to the next task no longer flips it." },
  { name: "presentWaitMs", group: "turning", label: "Turn back anyway after quiet of", unit: "ms", value: 2600, min: 500, max: 8000, step: 100,
    effect: "A finished task that nobody speaks about holds the work pose longer." },
  { name: "minDepthMs", group: "turning", label: "Shortest stay in depth", unit: "ms", value: 1800, min: 0, max: 6000, step: 100,
    effect: "Talk cannot pull the stage flat so soon after it folded back. A stop always can." },
  { name: "minFlatMs", group: "turning", label: "Shortest stay flat", unit: "ms", value: 2200, min: 0, max: 8000, step: 100,
    effect: "A held task waits longer before the stage may fold back to it." },

  // --- Talk: the pull toward you while she works -----------------------------
  { name: "pullUp", group: "talk", label: "Pull needed to take the stage", unit: "pull", value: 1, min: 0.4, max: 2.5, step: 0.05,
    effect: "It takes more talk to pull her away from the work." },
  { name: "pullDown", group: "talk", label: "Pull must fall below", unit: "pull", value: 0.35, min: 0.05, max: 0.95, step: 0.05,
    effect: "A held task goes back to work sooner after the talk dies down." },
  { name: "speechPullMs", group: "talk", label: "Talk that fills the pull alone", unit: "ms", value: 6000, min: 2000, max: 25000, step: 250,
    effect: "You can speak about other things for longer before the stage comes to you. Counted in recognized words, three to the second." },
  { name: "steerShare", group: "talk", label: "How much steering counts", unit: "share", value: 0.2, min: 0, max: 1, step: 0.05,
    effect: "Long remarks about the work pull harder: at 0 they never take the stage." },
  { name: "museShare", group: "talk", label: "How much thinking aloud counts", unit: "share", value: 0.25, min: 0, max: 1, step: 0.05,
    effect: "Musing beside the work pulls harder." },
  { name: "askShare", group: "talk", label: "How much a question about the work counts", unit: "share", value: 0.45, min: 0, max: 1, step: 0.05,
    effect: "Questions about the work pull harder." },
  { name: "decayMs", group: "talk", label: "Pull fades over", unit: "ms", value: 5000, min: 800, max: 20000, step: 200,
    effect: "Remarks spread further apart still add up." },
  { name: "longAnswerMs", group: "talk", label: "An answer this long is her engaging", unit: "ms", value: 4000, min: 1000, max: 12000, step: 250,
    effect: "Her answer to talk must run longer before it counts as a conversation under way. Talk never takes the stage alone: it takes her engaging with it." },
  { name: "exchangePull", group: "talk", label: "Pull from each exchange of talk", unit: "pull", value: 0.4, min: 0, max: 1.5, step: 0.05,
    effect: "A back-and-forth with her takes the stage in fewer turns." },
  { name: "exchangeWindowMs", group: "talk", label: "An exchange is a remark within", unit: "ms", value: 8000, min: 1000, max: 20000, step: 250,
    effect: "A slower reply to her answer still counts as the same conversation." },
  { name: "shiftPull", group: "talk", label: "Pull from \"by the way\"", unit: "pull", value: 0.5, min: 0, max: 1.5, step: 0.05,
    effect: "A change of subject takes the stage with less talk after it." },
  { name: "namedBoost", group: "talk", label: "Extra pull when you say her name", unit: "share", value: 0.5, min: 0, max: 2, step: 0.1,
    effect: "Opening with her name pulls harder." },

  // --- Stops ------------------------------------------------------------------
  { name: "hardStopMs", group: "stops", label: "Believe \"stop\" after", unit: "ms", value: 450, min: 0, max: 2000, step: 50,
    effect: "The stage waits longer after a plain stop before it comes to you." },
  { name: "stopMidSentenceMs", group: "stops", label: "Believe \"stop\" said mid-sentence after", unit: "ms", value: 1200, min: 200, max: 4000, step: 50,
    effect: "When you say stop and keep talking, the stage waits longer for your next words before it comes to you." },
  { name: "softStopMs", group: "stops", label: "Believe \"wait\" after", unit: "ms", value: 1500, min: 200, max: 4000, step: 50,
    effect: "\"Wait…\" has longer to turn into a correction (\"wait, make that 12\") before the stage comes to you." },
  { name: "confirmWaitMs", group: "stops", label: "Wait for her answer to \"hold on, …\" for", unit: "ms", value: 2500, min: 500, max: 3000, step: 100,
    effect: "A soft stop followed by talk keeps the work frozen longer while it waits to see whether she takes it as meant for her." },

  // --- Your hands on the canvas ------------------------------------------------
  { name: "handsSustainMs", group: "hands", label: "Working by hand this long takes the canvas", unit: "ms", value: 3000, min: 500, max: 10000, step: 250,
    effect: "You can edit by hand for longer before she gives you the canvas." },
  { name: "handsGapMs", group: "hands", label: "Touches further apart start over", unit: "ms", value: 2500, min: 300, max: 5000, step: 100,
    effect: "Slower touches still count as one stretch of working by hand." },
  { name: "handsIdleMs", group: "hands", label: "She takes the canvas back after", unit: "ms", value: 5000, min: 1000, max: 20000, step: 250,
    effect: "She waits longer after your last touch before she goes on." },

  // --- Resuming ----------------------------------------------------------------
  { name: "ackMaxMs", group: "resuming", label: "A reply this short is a go-ahead", unit: "ms", value: 2500, min: 500, max: 6000, step: 100,
    effect: "Longer replies to \"go on\" or to steering still count as her going back to work." },
  { name: "resumeWaitMs", group: "resuming", label: "After \"go on\", wait for her for", unit: "ms", value: 1500, min: 0, max: 5000, step: 100,
    effect: "The stage waits longer for her to answer \"go on\" before folding back on your word alone." },
  { name: "quietResumeMs", group: "resuming", label: "Go back to work after quiet of", unit: "ms", value: 4500, min: 1000, max: 20000, step: 250,
    effect: "After talk took the stage, she waits through a longer silence before going back to work." },
  { name: "nudgeMs", group: "resuming", label: "Ask about stopped work after quiet of", unit: "ms", value: 12000, min: 0, max: 60000, step: 500,
    effect: "After you stop the work, she waits longer in silence before asking, once, whether to pick it back up. At 0 she never asks." },

  // --- The glance -------------------------------------------------------------
  { name: "listenGlance", group: "glance", label: "Glance while you speak", unit: "share", value: 0, min: 0, max: 1, step: 0.05,
    effect: "She turns further toward you while you speak beside the work, and when a word of yours holds it. At 0 your voice does not move her panel, whatever her glance at a first sound, its filling and its lingering are set to: that she listens is seen in the light at her panel's edge." },
  { name: "glanceOnVoice", group: "glance", label: "Glance at your first sound", unit: "share", value: 0.4, min: 0, max: 1, step: 0.05,
    effect: "She looks further round the moment you make a sound." },
  { name: "glanceRampMs", group: "glance", label: "Full glance after", unit: "ms", value: 1400, min: 100, max: 5000, step: 100,
    effect: "She takes longer to turn all the way to you as you keep talking." },
  { name: "glanceHoldMs", group: "glance", label: "Glance lingers for", unit: "ms", value: 1200, min: 0, max: 5000, step: 100,
    effect: "She keeps looking at you longer after you stop." },
  { name: "answerGlance", group: "glance", label: "Glance while she answers you", unit: "share", value: 0, min: 0, max: 1, step: 0.05,
    effect: "She faces you more while she answers a remark." },
  { name: "askWaitMs", group: "glance", label: "Face you after asking, for", unit: "ms", value: 6000, min: 0, max: 20000, step: 250,
    effect: "After she asks you something mid-work, she keeps facing you longer while she waits for the answer." },
  { name: "statusGlance", group: "glance", label: "Glance during her own updates", unit: "share", value: 0, min: 0, max: 1, step: 0.05,
    effect: "She looks round further when she says where the work stands." },
  { name: "noWordsMs", group: "glance", label: "A sound with no words is noise after", unit: "ms", value: 1300, min: 300, max: 4000, step: 100,
    effect: "A cough or a door holds her glance longer before she looks back at the work." },
]);

/**
 * @typedef {Record<string, number>} Settings the thresholds' values, by name
 */

/** @returns {Settings} */
export function defaults() {
  /** @type {Settings} */
  const settings = {};
  for (const threshold of THRESHOLDS) settings[threshold.name] = threshold.value;
  return settings;
}

/**
 * The thresholds that turn her panel toward the person for talk while she stays at work, each with the value
 * it has when that turn is on: what she gives to listening, to answering, and to her own updates. By default
 * the three stand at 0: her panel keeps its place for talk, and turns only with the stage, or to face the
 * person while a question of hers waits for its answer.
 */
export const TALK_TURN = Object.freeze({ listenGlance: 1, answerGlance: 0.6, statusGlance: 0.15 });

/**
 * Whether her panel turns toward the person for talk while she stays at work, under some settings.
 *
 * @param {Settings} settings whole settings, as `settingsFrom` gives them
 * @returns {boolean}
 */
export function turnsForTalk(settings) {
  return Object.keys(TALK_TURN).some((name) => settings[name] > 0);
}

/**
 * Settings with that turn on or off as a whole: on gives the three the values they have when it is on, off
 * puts them at 0. Nothing else is touched, and what was given is left as it was.
 *
 * @param {Settings} settings whole settings, as `settingsFrom` gives them
 * @param {boolean} on
 * @returns {Settings}
 */
export function withTalkTurn(settings, on) {
  const next = { ...settings };
  for (const [name, turned] of Object.entries(TALK_TURN)) next[name] = on === true ? turned : 0;
  return next;
}

/**
 * Settings with every value inside its range, and anything unknown or missing taken from the defaults.
 *
 * @param {Partial<Settings>} [given]
 * @returns {Settings}
 */
export function settingsFrom(given = {}) {
  const settings = defaults();
  if (!given || typeof given !== "object") return settings;
  for (const threshold of THRESHOLDS) {
    const kept = given[threshold.name];
    // A number, or the text of one. Nothing, null and empty text are not zero.
    const value = typeof kept === "number" ? kept : typeof kept === "string" && kept.trim() !== "" ? Number(kept) : NaN;
    if (Number.isFinite(value)) settings[threshold.name] = Math.min(threshold.max, Math.max(threshold.min, value));
  }
  return settings;
}
