/**
 * What an assistant session is minted with: her prompt, her tool
 * instructions and the tools she calls on the phone. The text lives in
 * plain files beside this one so it reads as prose, and the iOS app's tests
 * read tools.json so its handlers can't drift from what is minted.
 */
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8").trim();

/** `personality.system_prompt`: who she is on the phone, and which requests she hands off. */
export const PERSONA = read("persona.txt");

/**
 * `personality.persona_id`: whose face and voice she has, one of the API's own
 * personas. The prompt gives her the same name, and the app shows it.
 */
export const PERSONA_ID = "mira";

/** `interface_setup.delegation.responses.instructions`, before the NOW line. Plain text, no markup. */
export const BACKEND = read("backend.txt");

/** Her tools, in the delegation's flat tool shape. The phone runs every one. */
export const TOOLS = Object.freeze(JSON.parse(read("tools.json")));

/** The phone never publishes a camera: she sees only the photos the person chooses to show her. */
export const VIDEO = Object.freeze({ input: { camera: false } });

/** Her own tools: she may hang up after her goodbye. */
export const RUNTIME_TOOLS = Object.freeze({ end_call: true, switch_identity: false });

/** The zone used when the phone sends none, or one this runtime doesn't know. */
export const DEFAULT_ZONE = "UTC";

/** The phone's IANA time zone, when it is a real one; otherwise the default. */
export function zoneFrom(value) {
  if (typeof value !== "string" || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return DEFAULT_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return DEFAULT_ZONE;
  }
}

/** One line her tool instructions end with, to read dates against, such as "Saturday, November 7, 2026, 7:24 PM, America/Los_Angeles (GMT-08:00)". */
export function nowLine(zone, now = new Date()) {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(now);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  return `NOW: ${when}, ${zone} (${offset === "GMT" ? "GMT+00:00" : offset}).`;
}

/** Her tool instructions for one session: the fixed text, then the phone's local time. */
export function backendFor(body, now = new Date()) {
  return `${BACKEND}\n\n${nowLine(zoneFrom(body?.timezone), now)}`;
}
