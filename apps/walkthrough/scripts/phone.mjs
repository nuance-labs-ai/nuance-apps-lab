/**
 * A phone beside the call's page: what `play.mjs --share` does with the
 * board on a phone, as steps another script can take with no call.
 *
 * The call's page shows its board the way a person asks for it: the button,
 * then the sheet's one press. A second browser, sized and touched as a phone
 * and saying that it is one, opens the address the sheet shows, types the
 * code and presses Open the board. From then on each screen can be asked
 * what its board shows of the stop in play, the phone can point at a part
 * of the map, and the call's page can stop showing.
 *
 * Nothing here starts a call or asks a model anything: what is pressed is
 * the board's, on either screen.
 */

/** A phone, as Playwright takes one: its screen, a finger for a pointer, and what Safari on a phone says it is. */
export const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
};

/** How long the sheet may take to show a code, a phone to be let in and told the board, and a screen to say what was pressed. */
const SHOWN_MS = 20_000;
const IN_MS = 20_000;
const SAID_MS = 10_000;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * The call's page shows its board: Show on your phone, then the sheet's one press, which agrees to it.
 *
 * @param {import("playwright").Page} large the call's page
 * @returns {Promise<{ok: true, address: string, code: string}|{ok: false, problem: string}>} the address and
 *   the six digits the sheet shows, or the sentence it says when the board cannot be shown
 */
export async function showBoard(large) {
  await large.locator("#hands").click();
  await large.locator("#board .hands-sheet .hands-go").click();
  const sheet = '#board .hands-sheet[data-face="code"] .hands-digits';
  const refusal = "#board .hands-sheet .hands-problem";
  try {
    await large.waitForSelector(`${sheet}, ${refusal}`, { timeout: SHOWN_MS });
  } catch {
    return { ok: false, problem: "the sheet showed neither a code nor why not" };
  }
  if ((await large.locator(sheet).count()) === 0) return { ok: false, problem: (await large.locator(refusal).first().textContent()) ?? "" };
  return {
    ok: true,
    ...(await large.evaluate(() => ({
      address: document.querySelector("#board .hands-address").textContent.trim(),
      code: document.querySelector("#board .hands-digits").textContent.replace(/\s/g, ""),
    }))),
  };
}

/**
 * A phone opens the address, types the code and presses Open the board.
 *
 * @param {import("playwright").BrowserType} engine the browser the phone's page is opened in: WebKit, as Safari is
 * @param {{address: string, code: string}} shown what the other screen's sheet shows
 * @returns {Promise<{page: import("playwright").Page, errors: string[], asked: string[], close: () => Promise<void>}>}
 *   the phone's page once it is told the board, what it wrote as errors, every request it made, and the way
 *   to close its browser
 */
export async function openPhone(engine, { address, code }) {
  const browser = await engine.launch();
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  const [errors, asked] = [[], []];
  page.on("pageerror", (error) => errors.push(error.message));
  // What the browser itself writes of an answer that refuses the phone is no error of the page's.
  page.on("console", (message) => message.type() === "error" && !message.text().includes("Failed to load resource") && errors.push(message.text()));
  page.on("request", (sent) => asked.push(`${sent.method()} ${new URL(sent.url()).pathname}`));
  try {
    await page.goto(`http://${address}/`);
    await page.waitForFunction(() => document.body.dataset.hand === "code" && !document.getElementById("hand-way").hidden, null, { timeout: IN_MS });
    await page.locator("#hand-code").fill(code);
    await page.locator("#hand-open").tap();
    // Let in, and told the board: what stands in the board's place is gone.
    await page.waitForFunction(() => document.body.dataset.hand === "live" && document.getElementById("hand-away").hidden && document.querySelectorAll('#tabs [role="tab"]').length > 0, null, { timeout: IN_MS });
  } catch (error) {
    await browser.close();
    throw error;
  }
  return { page, errors, asked, close: () => browser.close() };
}

/**
 * What a board shows of the stop in play. Runs in either page.
 *
 * @returns {{stop: number|null, altitude: string|null, lit: string|null, front: string|null}} the stop the
 *   walkthrough's tab says it is on, the altitude the board is at, what is lit there (the stop's lines, its
 *   part of the map, or its step of the chart; `null` with nothing lit in sight), and the tab in front
 */
export function stopShown() {
  const seen = (node) => Boolean(node) && node.getClientRects().length > 0;
  const tabs = [...document.querySelectorAll('#tabs [role="tab"]')];
  const note = tabs.map((tab) => tab.querySelector(".tab-note")?.textContent ?? "").find((text) => /^(Stop \d+ of \d+|Paused at stop \d+)$/.test(text));
  const lines = [...document.querySelectorAll("#surface .code-body")].filter(seen).flatMap((body) => [...body.querySelectorAll(".ln.lit")].map((line) => Number(line.dataset.line)));
  const part = [...document.querySelectorAll('#surface .part[data-state="current"]')].find(seen);
  const step = [...document.querySelectorAll('#surface .flow-steps .step[data-state="current"]')].find(seen);
  return {
    stop: note ? Number(note.match(/\d+/)[0]) : null,
    altitude: [...document.querySelectorAll('#surface [role="radio"]')].find((radio) => seen(radio) && radio.getAttribute("aria-checked") === "true")?.textContent.trim() ?? null,
    lit: lines.length > 0 ? `lines ${lines[0]} to ${lines[lines.length - 1]}` : part ? `the part ${part.dataset.part}` : step ? `step ${step.dataset.stop}` : null,
    front: tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.querySelector(".tab-title")?.textContent ?? null,
  };
}

/**
 * Waits for the phone's board to show the stop the large screen's board shows, lit, and says how long it took.
 * The two agree when both are on stop `stop` with something lit, and, looked at from the same altitude, with
 * the same thing lit: each screen's altitude is its own.
 *
 * @param {import("playwright").Page} large
 * @param {import("playwright").Page} phone
 * @param {number} stop the stop the call's page says it is on, counting from 1
 * @param {{within?: number, since?: number}} [wait] how long to wait, and when the stop began (now, with none)
 * @returns {Promise<{same: boolean, after: number, large: object, phone: object}>} `after` in milliseconds
 *   from `since`; what each board showed when they agreed, or when the wait was over
 */
export async function agreed(large, phone, stop, { within = SAID_MS, since = Date.now() } = {}) {
  const deadline = Date.now() + within;
  let [there, here] = [null, null];
  for (;;) {
    [there, here] = await Promise.all([large.evaluate(stopShown), phone.evaluate(stopShown)]);
    const same = there.stop === stop && here.stop === stop && there.lit !== null && here.lit !== null && (there.altitude !== here.altitude || there.lit === here.lit);
    if (same || Date.now() >= deadline) return { same, after: Date.now() - since, large: there, phone: here };
    await pause(120);
  }
}

/**
 * On the phone: the Project tab, the Map, and a tap on a part of it, which points at it for the next question.
 *
 * @param {import("playwright").Page} phone
 * @param {string|null} [wanted] the part's id; the first part of the map with none
 * @returns {Promise<{id: string, name: string}|null>} the part, by its id and as the phone's own line names
 *   it; `null` where the phone's board has no map to point at, or says nothing of the tap
 */
export async function pointAtPart(phone, wanted = null) {
  await phone.locator('#tabs [role="tab"]').first().tap();
  await phone.getByRole("radio", { name: "Map", exact: true }).first().tap();
  const part = wanted ? phone.locator(`#surface .part[data-part="${wanted}"]`) : phone.locator("#surface .part").first();
  try {
    await part.waitFor({ timeout: SAID_MS });
    const id = await part.getAttribute("data-part");
    // A part that is picked already is pointed at: a second tap would go down into it.
    if ((await part.getAttribute("aria-pressed")) !== "true") await part.tap();
    await phone.waitForFunction(() => !document.getElementById("hand-pick").hidden, null, { timeout: SAID_MS });
    return { id, name: (await phone.locator("#hand-pick-name").textContent()) ?? "" };
  } catch {
    return null;
  }
}

/**
 * On the call's page: the button, which now says who is shown the board, and Stop showing. Answers what the
 * phone then says.
 *
 * @param {import("playwright").Page} large
 * @param {import("playwright").Page} phone
 * @returns {Promise<{ended: boolean, line: string, title: string, words: string, button: string}>} whether
 *   the phone was told that the board is shown no more, its line, what stands in its board's place, and what
 *   the call's page's button says again
 */
export async function stopShowing(large, phone) {
  // The sheet is shut once a phone is in: the button opens it on who is in. One left open has the same button.
  const stop = large.locator("#board .hands-sheet .hands-stop");
  if (!(await stop.isVisible())) await large.locator("#hands").click();
  await stop.click();
  const ended = await phone.waitForFunction(() => document.body.dataset.hand === "ended", null, { timeout: SAID_MS }).then(
    () => true,
    () => false,
  );
  const said = await phone.evaluate(() => ({
    line: document.getElementById("hand-line").textContent,
    title: document.getElementById("hand-away").hidden ? "" : document.getElementById("hand-away-title").textContent,
    words: document.getElementById("hand-away").hidden ? "" : document.getElementById("hand-away-words").textContent,
  }));
  return { ended, ...said, button: (await large.locator("#hands .hands-words").textContent()) ?? "" };
}
