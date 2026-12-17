import ActivityKit
import Foundation

/// Mira's Live Activity: it starts when she is called up and ends with the
/// conversation. Called up by a button she lives in the Dynamic Island, with no
/// app on screen: the island shows her, her words and her questions, and the
/// app opens only to answer what the island can't. Compiled into the app and its widgets.
nonisolated struct PersonaActivityAttributes: ActivityAttributes {
    nonisolated struct ContentState: Codable, Hashable {
        nonisolated enum Mode: String, Codable, Hashable {
            case connecting, listening, speaking, thinking, asking, ended

            /// A few words for what she's doing.
            var words: String {
                switch self {
                case .connecting: "Coming in"
                case .listening: "Listening"
                case .speaking: "Speaking"
                case .thinking: "Working on it"
                case .asking: "Needs your answer"
                case .ended: "Done"
                }
            }

            var symbol: String {
                switch self {
                case .connecting: "ellipsis"
                case .listening: "waveform"
                case .speaking: "waveform"
                case .thinking: "sparkle"
                case .asking: "hand.tap.fill"
                case .ended: "checkmark"
                }
            }
        }

        /// A question she is asking, and the answers the island can take.
        nonisolated struct Question: Codable, Hashable {
            /// The `ask` call it answers.
            var id: String
            var title: String
            /// Up to three short answers to tap in the island; empty when only the app can answer.
            var answers: [String]
        }

        var mode: Mode
        /// Her latest words, or what a control on the phone is asking.
        var line: String
        /// What she's asking, while she waits for an answer.
        var question: Question?
        /// Her latest frame in `IslandPortrait`'s keychain group; nil shows her portrait from the assets.
        var portrait: String?
        /// The person's microphone is off.
        var muted: Bool
        /// When she joined; nil while she's still on her way, as a call being placed.
        var connectedAt: Date?
        /// The offline demo, not her: the island says so.
        var demo: Bool

        init(mode: Mode, line: String, question: Question? = nil, portrait: String? = nil, muted: Bool = false,
             connectedAt: Date? = nil, demo: Bool = false) {
            self.mode = mode
            self.line = line
            self.question = question
            self.portrait = portrait
            self.muted = muted
            self.connectedAt = connectedAt
            self.demo = demo
        }
    }

    var startedAt: Date
}

/// Where the app opens from her Live Activity.
nonisolated enum PersonaLinks {
    static let scheme = "ai.nuancelabs.assistant"
    static let open = URL(string: "\(scheme)://open")!
    static let talk = URL(string: "\(scheme)://talk")!
}
