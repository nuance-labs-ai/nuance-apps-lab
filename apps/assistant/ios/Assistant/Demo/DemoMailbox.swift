import Foundation

/// The demo's Gmail and X: three made-up emails and a few posts, read as the
/// real ones are, and a send or a post that goes nowhere.
final class DemoMailbox: Mailbox {
    let gmailAddress: String? = "you@example.com"
    let xHandle: String? = "you"
    /// What the demo would have sent or posted, newest last.
    private(set) var outbox: [String] = []

    private static let start = Date.now.addingTimeInterval(-3 * 3_600)

    private static let mail: [Gmail.Message] = [
        Gmail.Message(id: "demo-alex", thread: "demo-alex", from: Mail.Address(name: "Alex Rivera", email: "alex@example.com"),
                      subject: "Dinner Friday?", date: start.addingTimeInterval(9_000),
                      snippet: "Are we still on for Friday? I can book Flour + Water for 7 if that works for you.",
                      text: "Are we still on for Friday? I can book Flour + Water for 7 if that works for you.\n\nAlex",
                      messageID: "<demo-alex@example.com>"),
        Gmail.Message(id: "demo-maya", thread: "demo-maya", from: Mail.Address(name: "Maya Chen", email: "maya@example.com"),
                      subject: "Draft for review", date: start.addingTimeInterval(5_400),
                      snippet: "Here's the launch draft. Could you look at the second section before Thursday?",
                      text: "Here's the launch draft. Could you look at the second section before Thursday? The rest is close.\n\nThanks,\nMaya",
                      messageID: "<demo-maya@example.com>"),
        Gmail.Message(id: "demo-trip", thread: "demo-trip", from: Mail.Address(name: "Skyline Air", email: "trips@example.com"),
                      subject: "Your trip to Denver", date: start,
                      snippet: "Your flight on Saturday leaves at 8:40 AM from Terminal 2.",
                      text: "Your flight on Saturday leaves at 8:40 AM from Terminal 2. Check-in opens 24 hours before.",
                      messageID: "<demo-trip@example.com>"),
    ]

    private static let mentions: [XClient.Post] = [
        XClient.Post(id: "demo-p1", text: "@you the demo yesterday was great. Is the recording up anywhere?", name: "Alex Rivera", handle: "alexr",
                     when: start.addingTimeInterval(8_000)),
        XClient.Post(id: "demo-p2", text: "@you coffee this week? I'm near Mint Plaza on Wednesday.", name: "Maya Chen", handle: "mayac",
                     when: start.addingTimeInterval(4_000)),
    ]

    private static let following: [XClient.Post] = [
        XClient.Post(id: "demo-p3", text: "Fog's rolling in early tonight. Golden Gate's gone already.", name: "SF Weather Watch", handle: "sfweather",
                     when: start.addingTimeInterval(10_000)),
    ]

    func emails(_ query: String, max: Int) async throws -> [Gmail.Message] {
        Array(Self.mail.prefix(max))
    }

    func email(_ id: String, full: Bool) async throws -> Gmail.Message {
        guard let message = Self.mail.first(where: { $0.id == id }) else { throw AccountError.invalid("There's no email with that id.") }
        return message
    }

    func send(_ email: String, thread: String?) async throws {
        outbox.append(email)
    }

    func mentions() async throws -> [XClient.Post] { Self.mentions }
    func feed() async throws -> [XClient.Post] { Self.following }
    func search(_ query: String) async throws -> [XClient.Post] { Self.mentions + Self.following }

    func post(_ id: String) async throws -> XClient.Post {
        guard let post = (Self.mentions + Self.following).first(where: { $0.id == id }) else { throw AccountError.invalid("There's no post with that id.") }
        return post
    }

    func publish(_ text: String, replyingTo: String?) async throws -> String {
        outbox.append(text)
        return "demo-\(outbox.count)"
    }
}
