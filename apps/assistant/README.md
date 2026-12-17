# Mira, the iPhone's assistant

![Assistant for iPhone on a live call: a typed question about the weather, the app's tool she calls, and Mira answering on the phone with a weather card](assets/screenshot.png)

She is Mira, one of the API's own personas: every session asks for her face and
voice with `personality.persona_id: "mira"` (`agent/agent.js`), her prompt gives
her the name, and the app shows it. Her pictures in the app (`PersonaStill`,
`PersonaHome`, `PersonaPortrait`, `persona-loop.mp4` and the icon) are hers: the
still is the service's own picture of her and the loop is cut from a live
call, so the placeholders match the face that arrives.

Press the Action button and her live face floats over the Home Screen in a
picture-in-picture window, with her call in the Dynamic Island. iOS starts a
floating window only from an app on screen, so Mira shows for a moment first,
and the phone then goes to the Home Screen. The island shows her the way iOS
shows a call; held open, it has quick actions: **Mute**, **Today** and
**Weather** (each asks her, once she's listening) and **Open** (her own screen).
Settings › "A press shows" also offers **Island**, where no app shows, you stay
where you are and the island opens at once with her, and **Full screen**.

- **While she's on her way:** her portrait sits beside "CALLING" and where she
  is, with a green ring that fills. Folded, the island shows her face and the
  ring.
- **When she joins:** the call's time starts, and the folded island shows a green
  call timer and a camera. The island doesn't open again for her arrival: the
  press already opened it, and a second opening reads as a bounce.

iOS closes an opened island after a few seconds, or as soon as you touch
anything else; no app can keep it open. Hold the island to open it again, with
her latest face, the time, End and the quick actions. It opens by itself only on
the press and when she asks something. When the island can take the answer,
such as yes or no or one of three choices, you can tap it there. iOS draws the
island from still pictures, so her face there is her latest frame, a new one
every second and a half, each fading into the next.

Tap the island to see her live. Her own screen opens, and the island's black
capsule widens, drops and opens into a square just below the island, with her
live face in it, whole and uncropped. When a task needs something that is easier to tap than
to say, such as which restaurant, what time, how many people or the words of a
message, she asks for that control with a tool call (`ask`), and it rises from
the bottom as a white card. You can tap it or just answer aloud. What she did lands under her
as a small black island card: a timer counting down, the event she added, or
today's weather. Swipe her up, or tap the grabber at the foot of her square,
and the phone returns to the Home Screen. Once her video is playing, her square
becomes a picture-in-picture window. Her live face then floats over whatever you
open while the island keeps the call. Tap the window to come back
(`Stage/PictureInPicture.swift`). Before her video arrives, she folds back into
the Dynamic Island instead. iOS starts a picture-in-picture window only from an
app on screen, so the window can't open straight from the Action button. The red
End button puts her away for good.

iOS draws the Dynamic Island itself and takes only still pictures and text from
apps, so no app can play video inside it. Instead, the island's portrait is a
recent frame of her live video, replaced every second and a half. She moves
smoothly only on her own screen.

## Show her what's on screen

No app can see what another app is showing, but a Shortcut can take a
screenshot and hand it to her. Make one with two actions, **Take Screenshot**
and **Talk to Mira About This** (its Picture set to the screenshot), and put it
on the Action button (Settings › Action Button › Shortcut). A press then takes
the screenshot before Mira shows and opens her app straight onto it, with no
live window: the screenshot shows under her while she looks at it
(`look_at_picture`), and what she makes of it takes its place.

A recipe becomes a sheet to cook from (`show_recipe`):
- servings that rescale every amount;
- the ingredients, to tick off or add to Groceries in Reminders (`add_reminder`
  with a list and items);
- the steps, where the one with a time has its timer a tap away.

Starting the timer sets a system timer and the sheet gives way to her timer card.
Timers need Settings › Mira › Alarms on; until then the sheet says so and links
there. Other pictures she offers as a choice, such as an event from an
invitation.

The first run asks once whether the Shortcut may share the screenshot with Mira.
In debug builds, `-personaPicture <path>` calls her up with a picture without the
Shortcut (a relative path is in the app's Documents). With `-personaMode demo`
added, the demo cooks from the picture too.

In a conversation, the plus in the call bar shares a photo (from the library or
the camera) or a file. It shows on a card while she reads it, the person's words
"I'm sharing a photo with you." go to her, and `look_at_picture` hands it over:
a photo as one picture; a PDF as its first three pages and all its words; a text
file as its words (12,000 characters at most). The card goes once she has looked
and answered. In debug builds, `-personaShare <path>` shares a file once she's live.

## Shortcuts

She runs the person's own shortcuts: asked to run one by its name ("run my Good
Night shortcut"), she calls `run_shortcut`, the app opens it in the
Shortcuts app through an x-callback-url, and Shortcuts comes back to her app with
what the shortcut returned, which she tells them. A shortcut can do what her own
tools can't: Home scenes, other apps' actions, notes, files, websites. The phone
shows Shortcuts for a moment while it runs; a run that hasn't come back within two
minutes is given up on.

Their shortcuts can call her up in turn. Shortcuts lists her actions: Talk to Mira,
Talk to Mira About This (with a picture), and Ask Mira (with words, typed to her as
if said), so an automation can hand her a request.

## Gmail and X

She reads the person's email and their X, and drafts replies they send
themselves. They connect the accounts in Settings › Accounts:

- **Gmail** takes a Google sign-in, not a key: Google's API reads nobody's mail
  with an API key. The person pastes an OAuth client ID and taps Sign in with
  Google; the app signs in on Google's own page (PKCE, no client secret) and asks
  only to read mail and send it (`gmail.readonly`, `gmail.send`). To make the
  client ID, in Google Cloud: turn on the Gmail API, add the people who'll use it
  as test users on the OAuth consent screen, and make an OAuth client of type iOS
  for the app's bundle ID (`ai.nuancelabs.assistant`, or the one you set in
  `Signing.xcconfig`). Read scopes are restricted: a
  project in testing takes up to 100 test users, and Google signs them out after
  about a week; anything wider needs Google's verification.
- **X** takes the four keys from an app in the X Developer Console (API key and
  secret, and an access token and secret with Read and Write): every request is
  signed with them (OAuth 1.0a), as that account. X's API is pay-per-use: reading
  posts and posting spend the app's credits.

Keys and sign-ins stay in the phone's Keychain (`Accounts/Vault.swift`), never on
the token server and never with her. Her `inbox` tool (`Tools/InboxTool.swift`)
checks unread email or the posts that mention them (or searches, with `query`),
reads the people they follow on X (`feed`), reads one in full, and drafts a
`reply` or a new post or email (`write`). A draft rises as a sheet
(`Inputs/OutgoingSheet.swift`): what it answers, her words to edit, the account it
goes from, X's 280-character count, and Send or Post. Nothing goes out until the
person presses it; a scripted run never presses it. What she's told is short, and
one-time codes are left out of it (`Inbox.withoutCodes`), as phone numbers are
from everything.

To try it without anyone's accounts, run the stand-in server and launch the app
pointed at it: `node test/fake-accounts.mjs`, then `-personaAccounts
http://127.0.0.1:8899` in a debug build. It plays Google's sign-in, Gmail and X,
checks the PKCE verifier and every X signature, and keeps what was sent at
`/_outbox`; its X keys are at the top of the file. The demo has its own made-up
inbox (`Demo/DemoMailbox.swift`): "Check my email", "Reply to Alex", "What's new
on X" and "Post on X".

## Her screen

Her square sits large under the island while everything beneath her fits: her
words, what she made, the control she asked for. When it doesn't, she becomes a
smaller square at the top left with the call beside her (what she's doing, how
long the call has run, what she's done in it), and grows back once there's room
to spare. Past that, what's beneath her scrolls.

## Calling her up

| From | How | Where it is set up |
| --- | --- | --- |
| The Action button | the **Talk to Mira** control | Settings › Action Button › Controls |
| Control Center, the Lock Screen | the same control | Edit Controls |
| The Home Screen (one tap) | the **Talk to Mira** widget: her face and a pill | Edit Home Screen › Add Widget › Mira |
| Back Tap (double or triple tap on the back of the phone) | a one-step shortcut that runs **Talk to Mira** | Shortcuts, then Settings › Accessibility › Touch › Back Tap |
| Siri, Shortcuts, Spotlight | "Talk to Mira", "Ask Mira" | nothing to set up |
| The side button (press and hold) | `@AppIntent(schema: .assistant.activate)` | iPhone in Japan only, and only with Apple's `com.apple.developer.side-button-access.allow` entitlement (see `ios/Config/Signing.xcconfig.example`) |
| A link | `ai.nuancelabs.assistant://talk`, or `…://talk?ask=…` | |

Any app or web page can open a link, so a link is never taken as the person's
own request. `talk` calls her up and nothing more. The words of `talk?ask=…`
are not sent: once she's listening they appear as a draft in the field where
the person types to her, on one line of at most 300 characters, and go to her
only when the person presses Send (`ios/Assistant/App/IncomingLink.swift`).
A shortcut that should ask her something by itself uses the **Ask Mira**
action, which the person sets up in their own Shortcuts.

iOS doesn't let an app replace Siri. Outside Japan, the Action button is the
closest a third-party assistant gets to a hardware button. The side-button
intent is already in the app, so it shows up in Settings wherever Apple allows it.

With **Action button opens her full screen** on (in the app's Settings), the
Action button opens her own screen at once. The side button always does,
because iOS requires its intent to open the app.

Folding her back returns to the Home Screen through UIApplication's private
`suspend` (`ios/Assistant/App/HomeScreen.swift`). That's fine on your own
phone, but App Review would reject it.

## How it works

- **Her voice and face** come from a Nuance Live session. The token server
  (`server.mjs`) mints it with her prompt (`agent/persona.txt`), her tool
  instructions (`agent/backend.txt`, plus the phone's local time) and sixteen
  tools (`agent/tools.json`). The API key stays in the server. The iOS client in
  `ios/Assistant/Live` is plain Swift over LiveKit's Swift SDK, written from the
  API docs (see "Where the API integration is").
- **Generated controls** are one tool, `ask`. Its `kind` is one of `choice`,
  `multi_choice`, `text`, `number`, `slider`, `date`, `time`, `date_time`,
  `duration`, `confirm`, `contact`, `photo`, `location` or `rating`, and it also
  carries a title, options and a starting value. The phone checks the call
  (`Inputs/InputRequest.swift`), draws the card, and holds the tool call open
  until the person answers. The answer goes back as the result. Words said
  aloud while a card is up answer it as `answered_aloud`, and closing it answers
  `dismissed`. She hears a note that the card is up, so she points to it instead
  of reading it out.
- **The phone's tools**, all run on the phone: `timer` (AlarmKit, so it
  counts down in the Dynamic Island; it starts one, and pauses, resumes or
  cancels hers by label, which `TimerBook` remembers across conversations; a
  timer's card has Pause and Cancel buttons, follows changes made on the Lock
  Screen, and leaves once its timer is done), `add_reminder` (which, with a list
  and items, also adds lines to a list such as Groceries), `add_event`,
  `read_calendar` (EventKit), `find_contacts`, `send_message` (the system's
  Messages sheet, where the person taps Send), `call`, `find_places` and
  `directions` (Apple Maps), `weather` (Open-Meteo, or MET Norway when
  Open-Meteo hasn't answered in a second and a half; no key), and `browse_web`:
  a query looks things up in Wikipedia and DuckDuckGo's instant answers (no key;
  facts, not today's news), and a url opens the page, whose words go to her with
  a picture of it taken in an offscreen web view, also shown on its card; and
  `inbox`, their Gmail and X (see Gmail and X). A session runs at most 16 tools,
  and she has 16.
- **No phone numbers reach her.** Nuance Live ends a session as a policy
  violation when a tool's result, or her answer from it, holds a phone
  number to call (crisis lines aside), and those ends count toward pausing new
  conversations. So `find_contacts` gives the kinds of phone a contact has
  (mobile, work), `find_places` says `can_call`, and `call` and `send_message`
  take a contact's or a place's name and look the number up on the phone; a
  number goes in only when the person said it. Every tool result, note and
  instruction the app sends passes through `PhoneNumbers.redacted`
  (`Live/PhoneNumbers.swift`), which replaces the runtime's phone shapes, so a
  web page, a shortcut's output or a calendar note can't end the call. Cards on
  the phone still show numbers.
- **The island** (`Stage/Island.swift`): its rectangle comes from the
  status bar's safe area (126 × 37.33 pt, 11 pt down on 59-pt phones and 14 pt on
  62-pt ones). The morph interpolates one rounded shape from that capsule to her
  square: width leads, height and drop follow, and a spring overshoots slightly.
  Her picture is laid out at its final size and revealed through the growing
  shape. While a card is up, the square folds into the island grown wide, with
  the island in its top band and her face in a small square, and it stays folded
  between one card and the next. Every frame is whole on screen on every phone
  size.
- **The Live Activity** (`Widgets/`) is laid out like a call. Compact, it shows
  the call's time in green and a camera. Opened, her portrait sits on the left
  with the time over her name, and End and mute sit on the right; while she asks
  something, the question and its answers appear instead. The Lock Screen shows
  the same. The app opens the island with a silent alert (`Quiet.caf`) as she
  arrives and when she asks something, never for her replies: iOS closes the
  island a few seconds after each opening, so opening it per reply made it
  bounce (`Activity/LiveActivityController.swift`). Her face in the island comes from
  her live video. `Activity/PortraitCapture.swift` turns a frame into a
  252-pixel JPEG of her head and shoulders every second and a half and keeps the
  last three. They go in a keychain group that the app shares with its widgets
  (`Shared/IslandPortrait.swift`). An app group would need a capability added
  to the app ids; development profiles already allow a team's keychain groups.
  A timer she set gets its own AlarmKit countdown activity.

## Run it

You need a Mac with Xcode 27 and XcodeGen (`brew install xcodegen`), Node 22
and a Nuance API key. The app runs on iOS 26.2 and later. The Simulator is
enough for a first conversation; the Action button and her floating
picture-in-picture window need an iPhone.

No key is ever in the app. The key stays in the token server on your Mac.
Each time she is called up, the phone asks that server for one session token
(`POST /nuance-live-session`), which starts one conversation within a minute
and does nothing else. The server mints on the production API unless
`NUANCE_API_HOST` names another host, and its answer tells the phone which
host the token is for.

1. **The token server**, which holds the key:

   ```bash
   npm install                                              # from the repository root
   cp apps/assistant/.env.example apps/assistant/.env       # paste your key
   node --env-file=apps/assistant/.env apps/assistant/server.mjs   # http://127.0.0.1:8842
   ```

2. **The app, in the Simulator**: `cd apps/assistant/ios && xcodegen generate && open Assistant.xcodeproj`,
   then run the `Assistant` scheme on an iPhone simulator. Xcode fetches
   LiveKit's Swift SDK the first time. The Simulator shares the Mac's loopback,
   so the app finds the server at `http://127.0.0.1:8842` with nothing to set:
   tap **Talk to Mira**, allow the microphone, and she greets you. Without the
   server, the app falls back to an **offline demo**: her idle
   loop, scripted requests that use the real controls, and canned results that
   never touch your calendar, contacts, messages or maps. The chips on screen
   are the demo's requests.

3. **On an iPhone**, signing first: copy `Config/Signing.xcconfig.example` to
   `Config/Signing.xcconfig` (git-ignored) and set two lines in it:
   `DEVELOPMENT_TEAM`, your Apple developer team id, and `ASSISTANT_BUNDLE_ID`,
   an id of your own such as `com.example.assistant`. The default,
   `ai.nuancelabs.assistant`, is registered to Nuance's team, and Apple gives
   an app id to one team only. The widgets, the tests and the keychain group
   follow that one line; the link scheme stays `ai.nuancelabs.assistant://`.
   Xcode's automatic signing does the rest: the app's only entitlement is a
   keychain group, which needs no capability added.

   Then the server, on the network with a secret:
   `HOST=0.0.0.0 ASSISTANT_APP_SECRET=$(openssl rand -hex 16) node --env-file=apps/assistant/.env apps/assistant/server.mjs`.
   It refuses to listen beyond the Mac without a secret. In a terminal it
   prints an `ai.nuancelabs.assistant://connect?…` link that carries the Mac's
   address and the secret. Open it on the phone (AirDrop it, or paste it into
   Safari), tap **Use it**, and allow local network access. The app keeps the
   address and the secret and sends the secret with every request
   (`x-assistant-secret`); the API key never leaves the Mac. Keep the link to
   yourself: with it, anyone who can reach your Mac can start sessions on
   your key. The phone and the Mac must be on the same network, and the
   requests cross it as plain HTTP, so use one you trust. Then put
   **Talk to Mira** on the Action button.

4. **Keep the server on**: a server started in a terminal stops with that
   terminal, and the phone's presses then fall back to the offline demo, with
   no live window. To keep it on, run it as a launchd agent. Put `HOST=0.0.0.0`
   and the secret in `apps/assistant/.env`, so the server never prints the link
   outside a terminal. Then write
   `~/Library/LaunchAgents/com.example.assistant-token-server.plist` with
   `RunAtLoad` and `KeepAlive`, Node's absolute path, the absolute
   `--env-file` paths, and `apps/assistant/server.mjs`. Load it with
   `launchctl bootstrap gui/$(id -u) <plist>`, and stop it with
   `launchctl bootout gui/$(id -u)/com.example.assistant-token-server`.

Debug launch arguments for scripted runs and screenshots:
`-personaPreview <scene>` (`home`, `talking`, `receipts`, `agenda`, `failed`, or
any `ask` kind such as `choice` or `date_time`), `-personaDemo <scenario>`,
`-personaShowcase "<request>"`, `-personaAutoAnswer <seconds>`,
`-personaScript "a|b|@end"`, `-personaMuted`, `-personaMode live|demo`.

## Where the API integration is

To lift the integration into an app of your own, these are the pieces:

- **The route that mints a session token:** `app.js`. `SESSION` is everything
  a session is minted with, and `POST /nuance-live-session` passes it to
  `createNuanceLiveSessionRoute` from `packages/token-server`. `server.mjs`
  holds the key and listens. What is minted is in `agent/`: her prompt
  (`persona.txt`), her tool instructions (`backend.txt`) and her tools
  (`tools.json`).
- **Where the app asks for it:** `TokenServer.mint` in
  `ios/Assistant/Live/ConversationAPI.swift`.
- **Where the app connects:** `LiveSession.start` in
  `ios/Assistant/Live/LiveSession.swift`. It creates the conversation with the
  token (`ConversationAPI.create`, `POST /conversation` on the host the mint
  named), follows its events until the room is ready, and joins the LiveKit
  room (`Live/LiveRoom.swift`). Events then travel on the room's `nuance_live`
  data topic; `Live/Wire.swift` has the ones the app sends.
- **Where tools are defined:** `agent/tools.json`, minted with the session.
  `ToolName` in `ios/Assistant/Tools/Toolbox.swift` lists the same names, and a
  test fails when the two differ.
- **Where tools are answered:** her calls arrive in `LiveSession`
  (`response.output_item.done`, under "Her handed-off tasks"),
  `PhoneTools.run` in `ios/Assistant/Tools/PhoneTools.swift` runs each one, and
  the results go back as `function_call_output` items followed by one
  `response.create` (`Wire.functionOutput`, `Wire.respond`). `StepBook` in
  `Wire.swift` holds a step's results until every call in it has one.

