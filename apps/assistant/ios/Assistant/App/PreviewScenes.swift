#if DEBUG
import AVFoundation
import LiveKit
import SwiftUI

/// `-personaPreview window`: her live window's content while she's on her way, at a
/// small and a large window size. The simulator can't float a real window.
struct WindowPreview: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(white: 0.2), Color(white: 0.07)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
            VStack(spacing: 28) {
                WindowContent(words: "Calling Mira")
                    .frame(width: 170, height: 170)
                    .clipShape(.rect(cornerRadius: 12))
                WindowContent(words: "Waiting for a seat")
                    .frame(width: 260, height: 260)
                    .clipShape(.rect(cornerRadius: 14))
            }
        }
    }
}

/// The window's own content view controller, with her still and her arrival over it.
private struct WindowContent: UIViewControllerRepresentable {
    let words: String

    func makeUIViewController(context: Context) -> PiPWindowController {
        let layer = AVSampleBufferDisplayLayer()
        let renderer = PiPRenderer(layer: layer)
        let controller = PiPWindowController(layer: layer)
        if let still = UIImage(named: "PersonaStill")?.cgImage { renderer.show(still) }
        controller.overlay.show(words)
        context.coordinator.renderer = renderer
        return controller
    }

    func updateUIViewController(_ controller: PiPWindowController, context: Context) {}

    func makeCoordinator() -> Holder { Holder() }

    /// Keeps the renderer alive as long as the view.
    final class Holder {
        var renderer: PiPRenderer?
    }
}

/// Still scenes for screenshots: `-personaPreview <scene>` sets the app up in one
/// state, with no token server and no script. A scene named after an `ask` kind
/// shows that control.
enum PreviewScenes {
    static func model(for scene: String) -> AppModel {
        let app = AppModel(launch: LaunchOptions(arguments: []), settings: .load())
        guard scene != "home" else { return app }
        let conversation = Conversation(mode: .demo, driver: StillSession(), toolbox: DemoTools())
        app.stage(conversation, emergence: scene == "emerging" ? 0.45 : 1)
        Task {
            await conversation.start()
            apply(scene, to: conversation)
        }
        return app
    }

    private static func apply(_ scene: String, to conversation: Conversation) {
        switch scene {
        case "connecting":
            conversation.preview(stage: .connecting("Mira is coming in"))
        case "talking", "emerging":
            conversation.preview(lines: [(false, "Do I need an umbrella today?"), (true, "No umbrella today. It's sixty\u{2011}three and partly cloudy.")],
                                 receipts: [Receipt(style: .weather, symbol: "cloud.sun.fill", title: "Partly cloudy", detail: "San Francisco\nH\u{00A0}66°  L\u{00A0}54°  ·  10% rain", figure: "63°")],
                                 level: 0.3)
        case "long":
            conversation.preview(lines: [(true, "Ooh, let me see it."),
                                         (true, "Oh, that's a recording of our first call, isn't it? Two-ish seconds of me saying hi. What are you wanting to do with it?")])
        case "receipts":
            conversation.preview(lines: [(false, "Set a timer for the pasta"), (true, "Ten minutes for the pasta, starting now.")],
                                 receipts: [
                                    Receipt(style: .event, title: "Dinner at Delfina", detail: "Friday, 7:30 PM · Delfina"),
                                    Receipt(style: .timer, title: "Pasta", detail: "10 min", ends: .now.addingTimeInterval(600)),
                                 ])
        case "agenda":
            conversation.preview(lines: [(false, "What's on my calendar today?"), (true, "Three things: stand-up at ten, lunch with Priya, and the design review at four.")],
                                 receipts: [Receipt(style: .agenda, title: "Today", detail: "3 events", rows: [
                                    .init(id: 0, leading: "10:00 AM", text: "Stand-up"),
                                    .init(id: 1, leading: "12:30 PM", text: "Lunch with Priya"),
                                    .init(id: 2, leading: "4:00 PM", text: "Design review"),
                                 ])])
        case "failed":
            conversation.preview(stage: .failed("Mira's token server isn't running. Start it on your Mac with node apps/assistant/server.mjs, or try the demo in Settings."))
        default:
            if let (said, arguments) = asks[scene], case .success(let request) = InputRequest.read(arguments, id: "preview-\(scene)") {
                conversation.preview(lines: [(false, said), (true, "Sure.")])
                Task { _ = await conversation.ask(request) }
            }
        }
    }

    /// What the person said, and the control she asks for, by kind.
    static let asks: [String: (String, JSON)] = [
        "choice": ("Find a quiet Italian place for Friday", [
            "kind": "choice", "title": "Which one sounds good?",
            "options": ["Flour + Water | 0.6 mi, 2401 Harrison St", "Delfina | 0.9 mi, 3621 18th St", "Cotogna | 2.1 mi, 490 Pacific Ave", "Acquerello | 2.4 mi, 1722 Sacramento St"],
        ]),
        "multi_choice": ("Add the usual to my shopping list", [
            "kind": "multi_choice", "title": "Which ones?", "detail": "From your last three lists",
            "options": ["Oat milk", "Sourdough", "Eggs", "Coffee beans", "Lemons"],
        ]),
        "text": ("Tell Sam I'm running late", [
            "kind": "text", "title": "Here's your message", "detail": "To Sam Rivera", "text": "Hey! Running about ten minutes late, sorry. See you soon.", "action": "Send",
        ]),
        "number": ("Book a table at Delfina", ["kind": "number", "title": "How many people?", "value": "2", "min": 1, "max": 12, "unit": "people"]),
        "slider": ("Make it warmer in here", ["kind": "slider", "title": "What temperature?", "value": "70", "min": 60, "max": 80, "unit": "°F"]),
        "date": ("Plan a day out with Priya", ["kind": "date", "title": "Which day?"]),
        "time": ("Book dinner on Friday", ["kind": "time", "title": "What time on Friday?"]),
        "date_time": ("Remind me to call Mom", ["kind": "date_time", "title": "When should I remind you?"]),
        "duration": ("Set a timer for the pasta", ["kind": "duration", "title": "How long for the pasta?", "value": "600"]),
        "confirm": ("Cancel my 4 o'clock", [
            "kind": "confirm", "title": "Delete this event?", "text": "Design review, today at 4:00 PM, with 6 people invited.", "action": "Delete",
        ]),
        "contact": ("Send my address to someone", ["kind": "contact", "title": "Who should get it?"]),
        "photo": ("What's this plant?", ["kind": "photo", "title": "Show me the plant"]),
        "location": ("Find coffee near me", ["kind": "location", "title": "Share where you are?", "detail": "So I can look nearby"]),
        "rating": ("Dinner was great", ["kind": "rating", "title": "How was Delfina?"]),
    ]
}

/// A driver that goes live at once and does nothing else, for still scenes.
final class StillSession: ConversationDriver {
    private(set) var phase: LiveSession.Phase = .idle
    var onPhase: (LiveSession.Phase) -> Void = { _ in }
    var onLine: (LiveSession.Line) -> Void = { _ in }
    var onToolCall: (ToolCall) async -> ToolOutput = { _ in .failure("No tools.") }
    var onTasks: (_ active: Int) -> Void = { _ in }
    var onVideo: (RemoteVideoTrack) -> Void = { _ in }
    var onSpeaking: (_ persona: Float, _ user: Float) -> Void = { _, _ in }
    var onReplyDone: () -> Void = {}

    func start(opening: String?) async throws {
        phase = .live
        onPhase(.live)
    }

    func end() async {
        phase = .ended(reason: "close_requested", message: nil)
        onPhase(phase)
    }

    func note(_ text: String, revise: Bool) {}
    func typed(_ text: String) {}
    func setMicrophoneMuted(_ muted: Bool) {}
}
#endif
