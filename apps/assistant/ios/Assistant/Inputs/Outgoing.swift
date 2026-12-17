import Foundation

/// A reply or a new post she drafted, waiting on the phone: it goes out only
/// when the person presses Send or Post on it.
nonisolated struct Outgoing: Equatable, Sendable {
    nonisolated enum Service: String, Sendable {
        case gmail, x
    }

    /// What it answers: who wrote it and how it began.
    struct Quote: Equatable, Sendable {
        let from: String
        let text: String
    }

    let service: Service
    /// Who it goes to, as shown ("Alex Rivera", "@alexr"); nil for a new post.
    let to: String?
    /// An email's subject.
    let subject: String?
    let replyingTo: Quote?
    /// Her draft.
    let text: String
    /// The account it goes out from: an address or a handle.
    let account: String

    /// The most characters it may have: a post on X takes 280.
    var limit: Int? { service == .x ? 280 : nil }

    var action: String { service == .x ? "Post" : "Send" }

    /// The small capitals over the sheet.
    var label: String {
        switch (service, replyingTo != nil) {
        case (.gmail, true): "REPLY ON GMAIL"
        case (.gmail, false): "NEW EMAIL"
        case (.x, true): "REPLY ON X"
        case (.x, false): "POST ON X"
        }
    }

    var title: String {
        switch service {
        case .gmail: "To \(to ?? "them")"
        case .x: to.map { "Reply to \($0)" } ?? "New post"
        }
    }

    /// The sheet as she'd say it: "your reply to Alex Rivera on Gmail".
    var spoken: String {
        switch (service, replyingTo != nil) {
        case (.gmail, true): "your draft reply to \(to ?? "them") on Gmail"
        case (.gmail, false): "your draft of a new email to \(to ?? "them")"
        case (.x, true): "your draft reply to \(to ?? "them") on X"
        case (.x, false): "your draft of a new post on X"
        }
    }

    /// Whether `words` can go: something, and within the limit.
    func fits(_ words: String) -> Bool {
        let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        return !trimmed.isEmpty && limit.map { trimmed.count <= $0 } ?? true
    }
}
