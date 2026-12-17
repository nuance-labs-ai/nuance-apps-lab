/**
 * The microphone gate: when the person is speaking, measured on the page.
 *
 * The session sends no word of the person's voice starting or stopping, and
 * its transcript trails the voice by half a second, so the page measures the
 * level of the person's own microphone track. The persona's voice reaches
 * that microphone from the speakers, and her words are sent a moment after
 * her audio starts, so the level of her own audio track is measured too: the
 * gate's threshold is up from her first sound. The level maths, the gate and
 * the playback are pure; `createMic` is the thin Web Audio wiring around
 * them.
 */

/** How long the level must stay over the threshold before it counts as speech: longer than a click or a key. */
export const GATE_MS = 120;

/** How long the level must stay under the threshold before speech counts as over: longer than a breath between words. */
export const HANG_MS = 500;

/** The quietest level that can be speech, in dB below full scale. */
export const OPEN_DB = -45;

/** How far over the room's own noise a level must be to be speech. */
export const MARGIN_DB = 12;

/** How far under the opening threshold the level must fall for speech to be closing. */
export const RELEASE_DB = 6;

/** How much the threshold rises while the persona is speaking, so her voice from the speakers does not open the gate. */
export const ECHO_GUARD_DB = 12;

/** The quietest level of the persona's own audio that is her voice playing, in dB below full scale. */
export const PLAYING_DB = -50;

/** How long her voice counts as playing after her audio falls quiet: the speakers and the room trail it. */
export const PLAYING_HANG_MS = 400;

/** How often the wiring reads the level. */
export const FRAME_MS = 20;

/** The level of silence, and where the room's noise is taken to start. */
const SILENT_DB = -100;
const QUIET_ROOM_DB = -70;
/** The room's noise is never taken to be louder than this: a room that loud would hide speech. */
const LOUDEST_ROOM_DB = -36;

/**
 * The level of a frame of samples, in dB below full scale: 0 is the loudest a
 * signal can be, and silence is -100.
 *
 * @param {ArrayLike<number>} samples time-domain samples from -1 to 1
 * @returns {number}
 */
export function levelDb(samples) {
  const count = samples?.length ?? 0;
  if (count === 0) return SILENT_DB;
  let sum = 0;
  for (let i = 0; i < count; i += 1) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / count);
  if (!(rms > 0)) return SILENT_DB;
  return Math.max(SILENT_DB, 20 * Math.log10(rms));
}

/**
 * @typedef {object} GateSettings
 * @property {number} [gateMs]
 * @property {number} [hangMs]
 * @property {number} [openDb]
 * @property {number} [marginDb]
 * @property {number} [releaseDb]
 * @property {number} [echoGuardDb]
 */

/**
 * The gate: fed a level at a time, it answers when speech starts and ends.
 *
 * @param {GateSettings} [settings]
 * @returns {{
 *   step: (frame: {db: number, t: number, agentSpeaking?: boolean, muted?: boolean}) => "start" | "end" | null,
 *   open: () => boolean,
 *   threshold: (agentSpeaking?: boolean) => number,
 * }}
 *   `step` takes the level at time `t` (milliseconds on any steady clock) and answers "start" when the person
 *   began to speak, "end" when they stopped, and null otherwise. While `muted` it answers nothing, but for the
 *   "end" of speech that was under way when the mute came.
 */
export function createGate({ gateMs = GATE_MS, hangMs = HANG_MS, openDb = OPEN_DB, marginDb = MARGIN_DB, releaseDb = RELEASE_DB, echoGuardDb = ECHO_GUARD_DB } = {}) {
  let open = false;
  /** Since when the level has been over the threshold with the gate shut, or under it with the gate open. */
  let since = null;
  /** The room's own noise, followed while nobody speaks. */
  let room = QUIET_ROOM_DB;

  /**
   * Follows the room's noise: it falls at once and rises by `rise` of the gap a frame, so a word does not lift
   * it. Her voice from the speakers is not the room's, so it is not followed while she speaks.
   */
  function follow(db, rise) {
    room = Math.min(LOUDEST_ROOM_DB, Math.max(SILENT_DB, db < room ? db : room + (db - room) * rise));
  }

  const threshold = (agentSpeaking = false) => Math.max(openDb, room + marginDb) + (agentSpeaking ? echoGuardDb : 0);

  function step({ db, t, agentSpeaking = false, muted = false }) {
    if (muted) {
      since = null;
      if (!open) return null;
      open = false;
      return "end";
    }
    const opens = threshold(agentSpeaking);
    if (!open) {
      if (db >= opens) {
        if (since === null) since = t;
        if (t - since >= gateMs) {
          open = true;
          since = null;
          return "start";
        }
        return null;
      }
      since = null;
      if (!agentSpeaking) follow(db, 0.02);
      return null;
    }
    // Far slower while the gate is open: speech must not lift the room, but a steady noise that opened the
    // gate has to, or the gate would never shut on it.
    if (!agentSpeaking) follow(db, 0.002);
    if (db < opens - releaseDb) {
      if (since === null) since = t;
      if (t - since >= hangMs) {
        open = false;
        since = null;
        return "end";
      }
      return null;
    }
    since = null;
    return null;
  }

  return { step, open: () => open, threshold };
}

/**
 * Whether the persona's voice is playing, from the level of her own audio: fed a level at a time, it answers
 * true from the first frame with sound in it, with no wait, until her audio has been quiet for the hang time.
 * Sound is a level over the quietest a voice can be and over the track's own noise by the margin.
 *
 * @param {{openDb?: number, hangMs?: number, marginDb?: number}} [settings]
 * @returns {{step: (frame: {db: number, t: number}) => boolean}}
 */
export function createPlayback({ openDb = PLAYING_DB, hangMs = PLAYING_HANG_MS, marginDb = MARGIN_DB } = {}) {
  /** When her audio last had sound in it. */
  let soundAt = null;
  /** The track's own noise: it falls at once and rises slowly, so a steady hiss on it is not her voice for long. */
  let noise = SILENT_DB;
  return {
    step({ db, t }) {
      const sounds = db >= Math.max(openDb, noise + marginDb);
      noise = Math.max(SILENT_DB, db < noise ? db : noise + (db - noise) * 0.01);
      if (sounds) soundAt = t;
      return soundAt !== null && t - soundAt <= hangMs;
    },
  };
}

/**
 * Listens to the person's microphone track and says when they speak.
 *
 * @param {object} parts
 * @param {MediaStreamTrack} parts.track the person's own microphone track
 * @param {(speaking: boolean) => void} parts.onVoice called when speech starts (true) and ends (false)
 * @param {() => boolean} [parts.agentSpeaking] true while the persona's reply is under way, by the session's word
 * @param {() => boolean} [parts.muted] true while the person has muted the microphone
 * @param {GateSettings} [parts.settings]
 * @param {() => number} [parts.now]
 * @param {typeof AudioContext} [parts.AudioContext]
 * @param {typeof MediaStream} [parts.MediaStream]
 * @param {(fn: () => void, ms: number) => unknown} [parts.setInterval]
 * @param {(id: unknown) => void} [parts.clearInterval]
 * @returns {{stop: () => void, open: () => boolean, hear: (track: MediaStreamTrack | null) => void}}
 *   `hear` gives the gate the persona's own audio track, or takes it away with null: while that track has
 *   sound in it the gate's threshold is raised, as it is while `agentSpeaking` answers true.
 */
export function createMic({
  track,
  onVoice,
  agentSpeaking = () => false,
  muted = () => false,
  settings,
  now = () => globalThis.performance.now(),
  AudioContext: Context = globalThis.AudioContext ?? globalThis.webkitAudioContext,
  MediaStream: Stream = globalThis.MediaStream,
  setInterval: every = globalThis.setInterval.bind(globalThis),
  clearInterval: cancel = globalThis.clearInterval.bind(globalThis),
}) {
  const gate = createGate(settings);
  const context = new Context();

  /** One track's level, read a frame at a time. The analyser is a dead end: nothing of the track is played here. */
  function tap(of) {
    const source = context.createMediaStreamSource(new Stream([of]));
    const analyser = context.createAnalyser();
    // About 21 ms of sound at 48 kHz: one frame of the gate.
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
    return { track: of, source, analyser };
  }

  function untap(tapped) {
    try {
      tapped?.source.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  const own = tap(track);
  const samples = new Float32Array(own.analyser.fftSize);
  const level = (tapped) => {
    tapped.analyser.getFloatTimeDomainData(samples);
    return levelDb(samples);
  };
  /** The persona's own audio, once the gate is given it, and whether her voice is playing by it. */
  let hers = null;
  let playback = createPlayback();
  // A context made outside a press starts suspended in some browsers.
  void Promise.resolve(context.resume?.()).catch(() => {});

  let stopped = false;
  const timer = every(() => {
    if (stopped) return;
    const t = now();
    const db = level(own);
    // Her audio is read on the frame it plays, so the threshold is up before her voice has crossed the room.
    const playing = hers !== null && hers.track.readyState !== "ended" && playback.step({ db: level(hers), t });
    const edge = gate.step({ db, t, agentSpeaking: agentSpeaking() || playing, muted: muted() || track.readyState === "ended" });
    if (edge) onVoice(edge === "start");
  }, FRAME_MS);

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      cancel(timer);
      // Speech under way ends with the gate, so a start is never left without its end.
      if (gate.open()) onVoice(false);
      untap(own);
      untap(hers);
      hers = null;
      void Promise.resolve(context.close?.()).catch(() => {});
    },
    open: () => gate.open(),
    hear(next) {
      const to = next ?? null;
      if (stopped || to === (hers?.track ?? null)) return;
      untap(hers);
      hers = null;
      playback = createPlayback();
      if (to) hers = tap(to);
    },
  };
}
