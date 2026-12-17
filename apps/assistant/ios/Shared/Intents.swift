import AppIntents
import Foundation

/// Where an intent's request goes in the app. The app sets `handler` when it
/// starts; requests made before that wait for it, as on a cold start from the
/// Action button. Compiled into the app and its widgets: an intent that opens
/// the app runs in the app, where the handler is.
@MainActor
final class IntentHub {
    enum Source: String, Sendable {
        /// The Action button, Control Center or the Lock Screen's control.
        case control
        /// "Talk to Mira" through Siri, Shortcuts or Spotlight.
        case shortcut
        /// The side button, where the system allows it (iPhone in Japan).
        case sideButton
        case link
        case icon
    }

    enum Request: Equatable, Sendable {
        /// `presence`: where she appears, the Dynamic Island alone, her live window
        /// over the Home Screen, or her full screen.
        case summon(Source, as: Presence = .screen)
        case end
        /// An answer tapped in the Dynamic Island: which answer, to which question.
        case answer(question: String, index: Int)
        /// The island's mute button: the person's microphone off, or on again.
        case mute
        /// A quick action in the island: words typed to her, as if said.
        case ask(String)
        /// A Shortcut's "Ask Mira": she's called up if she isn't here, then asked, as if said.
        case request(String)
        /// Called up with a picture, such as a Shortcut's screenshot of what's on
        /// screen, for her to look at first.
        case picture(Data, as: Presence)
    }

    static let shared = IntentHub()
    private var waiting: [Request] = []

    var handler: ((Request) -> Void)? {
        didSet {
            guard let handler else { return }
            let owed = waiting
            waiting = []
            owed.forEach(handler)
        }
    }

    /// Whether the app has set its handler; in the widget extension it never does.
    var isReady: Bool { handler != nil }

    func handle(_ request: Request) {
        if let handler { handler(request) } else { waiting.append(request) }
    }

    /// Handles a request once the app has set its handler, waiting up to three
    /// seconds for a cold start: an intent's work must happen while it runs.
    func handleWhenReady(_ request: Request) async {
        for _ in 0..<60 where handler == nil {
            try? await Task.sleep(for: .milliseconds(50))
        }
        handle(request)
    }

    /// Whether she can be seen: in the Dynamic Island, or on screen. The app sets it.
    var visible: () -> Bool = { true }

    func isVisible() -> Bool { visible() }

    /// Waits for what the app set going for a request that iOS allows only while the
    /// intent runs, such as recording from the background. The app sets it.
    var settled: @MainActor () async -> Void = {}

    func settle() async { await settled() }
}

/// Where she appears when called.
nonisolated enum Presence: String, Sendable, CaseIterable {
    /// The Dynamic Island alone, over whatever is on screen; the app never shows.
    case island
    /// The island, and her live face in a picture-in-picture window over the Home
    /// Screen. iOS starts that window only from an app on screen, so the app shows
    /// for a moment.
    case window
    /// Her own full screen.
    case screen
}

/// What a button's press shows, kept in the app's defaults: her live window by default.
nonisolated enum CallStyle {
    static let key = "pressShows"
    /// The yes-or-no setting this replaced: on meant her full screen.
    private static let formerKey = "actionOpensApp"

    static var presence: Presence {
        if let saved = UserDefaults.standard.string(forKey: key), let presence = Presence(rawValue: saved) { return presence }
        return UserDefaults.standard.bool(forKey: formerKey) ? .screen : .window
    }
}

/// "Talk to Mira": the Action button, Control Center, the Lock Screen, the Home
/// Screen widget, Siri, Shortcuts and Spotlight all run this. She appears as
/// the settings say: the Dynamic Island alone, the island and her live window,
/// or her full screen. Recording from the background needs an audio recording
/// intent, and starting her Live Activity from the background needs a Live
/// Activity intent, so it is both; the activity is requested while the intent
/// runs, the only time iOS allows it.
nonisolated struct TalkToPersonaIntent: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Talk to Mira"
    static let description = IntentDescription("Calls Mira up in the Dynamic Island, ready to listen.")
    static let supportedModes: IntentModes = [.background, .foreground(.dynamic)]

    init() {}

    func perform() async throws -> some IntentResult {
        let presence = CallStyle.presence
        Log.line("pressed, for \(presence.rawValue); the app is \(await IntentHub.shared.isReady ? "ready" : "not ready yet")")
        // Summoned before the app comes forward, so its first frame is already hers.
        await IntentHub.shared.handleWhenReady(.summon(.control, as: presence))
        // Her window and her screen need the app; the island alone needs it only if
        // the island couldn't take her, since she must be seen.
        if presence != .island {
            try await comeForward()
        } else if await !IntentHub.shared.isVisible() {
            try await comeForward()
        }
        // The app comes forward while her microphone starts; the press lasts until it's on.
        await IntentHub.shared.settle()
        Log.line("done")
        return .result()
    }

    private func comeForward() async throws {
        Log.line("bringing the app forward")
        do {
            try await continueInForeground(alwaysConfirm: false)
        } catch {
            Log.line("the app couldn't come forward: \(error)")
            throw error
        }
    }
}

/// "Talk to Mira About This": a Shortcut hands it a picture, such as a "Take
/// Screenshot" of what's on screen, and her app opens straight onto it: the
/// picture shows while she reads it, and what she makes of it, such as a recipe
/// to use, takes its place. An app can't see other apps' screens; a screenshot
/// the person's own Shortcut takes is how she learns what's there.
struct TalkAboutThisIntent: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Talk to Mira About This"
    static let description = IntentDescription("Calls Mira up with a picture, such as a screenshot of what's on screen, for her to look at first.")
    static let supportedModes: IntentModes = [.background, .foreground(.dynamic)]

    @Parameter(title: "Picture", supportedContentTypes: [.image]) var picture: IntentFile

    static var parameterSummary: some ParameterSummary {
        Summary("Talk to Mira about \(\.$picture)")
    }

    init() {}

    func perform() async throws -> some IntentResult {
        let data = picture.data
        Log.line("called up with a picture (\(data.count / 1_024) KB)")
        await IntentHub.shared.handleWhenReady(.picture(data, as: .screen))
        try await continueInForeground(alwaysConfirm: false)
        await IntentHub.shared.settle()
        return .result()
    }
}

/// "Ask Mira": a Shortcut or an automation asks her something, as if the person
/// had said it, and her app opens on her answer. Her own tools can run the
/// person's shortcuts in turn (`run_shortcut`).
struct RequestIntent: AudioRecordingIntent, LiveActivityIntent {
    static let title: LocalizedStringResource = "Ask Mira"
    static let description = IntentDescription("Calls Mira up and asks her something, as if you'd said it.")
    static let supportedModes: IntentModes = [.background, .foreground(.dynamic)]

    @Parameter(title: "Request") var request: String

    static var parameterSummary: some ParameterSummary {
        Summary("Ask Mira \(\.$request)")
    }

    init() {}

    func perform() async throws -> some IntentResult {
        await IntentHub.shared.handleWhenReady(.request(request))
        try await continueInForeground(alwaysConfirm: false)
        await IntentHub.shared.settle()
        return .result()
    }
}

/// A tap on one of the answers her question shows in the Dynamic Island.
struct AnswerIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Answer Mira"
    static let isDiscoverable = false

    @Parameter(title: "Question") var question: String
    @Parameter(title: "Answer") var answer: Int

    init() {}

    init(question: String, answer: Int) {
        self.question = question
        self.answer = answer
    }

    func perform() async throws -> some IntentResult {
        await IntentHub.shared.handle(.answer(question: question, index: answer))
        return .result()
    }
}

/// The everyday requests the island's quick actions make.
nonisolated enum QuickAsk {
    static let today = "What's on my calendar today?"
    static let weather = "What's the weather like today?"
}

/// A quick action in the Dynamic Island or on the Lock Screen: asks her
/// something without a word. It waits until she is there and listening.
struct AskPersonaIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Ask Mira"
    static let isDiscoverable = false

    @Parameter(title: "Request") var prompt: String

    init() {}

    init(prompt: String) {
        self.prompt = prompt
    }

    func perform() async throws -> some IntentResult {
        await IntentHub.shared.handle(.ask(prompt))
        return .result()
    }
}

/// The Live Activity's mute button, in the Dynamic Island and on the Lock Screen.
nonisolated struct MuteIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Mute or unmute your microphone for Mira"
    static let isDiscoverable = false

    init() {}

    func perform() async throws -> some IntentResult {
        await IntentHub.shared.handle(.mute)
        return .result()
    }
}

/// The Live Activity's End, in the Dynamic Island and on the Lock Screen.
nonisolated struct EndConversationIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "End the conversation with Mira"
    static let isDiscoverable = false

    init() {}

    func perform() async throws -> some IntentResult {
        await IntentHub.shared.handle(.end)
        return .result()
    }
}
