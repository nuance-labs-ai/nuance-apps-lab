import Foundation

/// Where `inbox` reads and sends: the person's own accounts, or the demo's.
protocol Mailbox: AnyObject {
    /// The Gmail address connected; nil when Gmail isn't.
    var gmailAddress: String? { get }
    /// The X handle connected; nil when X isn't.
    var xHandle: String? { get }
    /// The newest messages a Gmail search finds, with their headers and snippets.
    func emails(_ query: String, max: Int) async throws -> [Gmail.Message]
    func email(_ id: String, full: Bool) async throws -> Gmail.Message
    /// Sends an RFC 2822 email, in `thread` when it answers one.
    func send(_ email: String, thread: String?) async throws
    func mentions() async throws -> [XClient.Post]
    func feed() async throws -> [XClient.Post]
    func search(_ query: String) async throws -> [XClient.Post]
    func post(_ id: String) async throws -> XClient.Post
    /// Posts `text`; gives the new post's id.
    func publish(_ text: String, replyingTo: String?) async throws -> String
}

/// `inbox`: their Gmail and X, once connected in Settings. What she reads comes
/// back short, one-time codes left out (phone numbers go at the wire), and as a
/// card; a reply or a new post waits on the phone as a draft and goes out only
/// when they press Send or Post.
enum InboxTool {
    /// What she asked for, checked.
    struct Ask: Equatable, Sendable {
        nonisolated enum Action: String, Sendable {
            case check, feed, read, reply, write
        }

        let service: Outgoing.Service
        let action: Action
        var id: String?
        var text: String?
        var to: String?
        var subject: String?
        var query: String?

        static func read(_ arguments: JSON) -> Result<Ask, ToolFailure> {
            guard let service = arguments.text("service").flatMap({ Outgoing.Service(rawValue: $0.lowercased()) }) else {
                return .failure(ToolFailure("inbox needs service: gmail or x."))
            }
            guard let action = arguments.text("action").flatMap({ Action(rawValue: $0.lowercased()) }) else {
                return .failure(ToolFailure("inbox needs action: check, feed, read, reply or write."))
            }
            let ask = Ask(service: service, action: action, id: arguments.text("id"), text: arguments.text("text"),
                          to: arguments.text("to"), subject: arguments.text("subject"), query: arguments.text("query"))
            switch action {
            case .read where ask.id == nil, .reply where ask.id == nil:
                return .failure(ToolFailure("\(action.rawValue) needs id: the email's or post's id, from check."))
            case .reply where ask.text == nil, .write where ask.text == nil:
                return .failure(ToolFailure("\(action.rawValue) needs text: your draft, in their voice."))
            case .feed where service == .gmail:
                return .failure(ToolFailure("feed is for X. For Gmail, use check."))
            case .write where service == .gmail && (ask.to == nil || ask.subject == nil):
                return .failure(ToolFailure("A new email needs to, an email address, and subject."))
            default:
                return .success(ask)
            }
        }
    }

    static func run(_ call: ToolCall, on surface: ToolSurface, mailbox: Mailbox) async -> ToolOutput {
        let ask: Ask
        switch Ask.read(call.arguments ?? [:]) {
        case .failure(let failure): return failure.output
        case .success(let read): ask = read
        }
        do {
            switch ask.service {
            case .gmail: return try await gmail(ask, call: call, on: surface, mailbox: mailbox)
            case .x: return try await x(ask, call: call, on: surface, mailbox: mailbox)
            }
        } catch let error as AccountError {
            return .failure(error.message)
        } catch {
            return .failure(error.localizedDescription)
        }
    }

    // MARK: Gmail

    private static func gmail(_ ask: Ask, call: ToolCall, on surface: ToolSurface, mailbox: Mailbox) async throws -> ToolOutput {
        guard let account = mailbox.gmailAddress else { throw AccountError.notConnected(service: "Gmail") }
        switch ask.action {
        case .check, .feed:
            var messages = try await mailbox.emails("in:inbox " + (ask.query ?? "is:unread"), max: 8)
            var note: String?
            if messages.isEmpty, ask.query == nil {
                messages = try await mailbox.emails("in:inbox", max: 5)
                note = "Nothing is unread. These are the newest in their inbox."
            }
            let title = ask.query.map { "Gmail: \($0)" } ?? (note == nil ? "\(messages.count) unread" : "Newest email")
            surface.show(Receipt(style: .email, title: title, detail: account, rows: rows(messages.map { "\($0.from?.shown ?? "Someone") · \($0.subject)" })))
            var result: [String: JSON] = ["emails": .array(messages.map(Inbox.about))]
            if let note { result["note"] = .string(note) }
            return .json(.object(result))
        case .read:
            let message = try await mailbox.email(ask.id ?? "", full: true)
            let from = message.from?.shown ?? "Someone"
            surface.show(Receipt(style: .email, title: message.subject.isEmpty ? "No subject" : message.subject,
                                 detail: "From \(from)" + (message.date.map { " · " + Spoken.moment($0) } ?? "")))
            return .json(Inbox.whole(message))
        case .reply:
            let original = try await mailbox.email(ask.id ?? "", full: false)
            guard let to = original.replyTo ?? original.from else { throw AccountError.invalid("That email has no sender to reply to.") }
            let subject = original.subject.lowercased().hasPrefix("re:") ? original.subject : "Re: " + original.subject
            let draft = Outgoing(service: .gmail, to: to.shown, subject: subject,
                                 replyingTo: .init(from: original.from?.shown ?? to.shown, text: original.snippet),
                                 text: ask.text ?? "", account: account)
            return await publish(draft, call: call, on: surface) { words in
                guard let email = Mail.reply(to: original, body: words) else { throw AccountError.invalid("The reply couldn't be written.") }
                try await mailbox.send(email, thread: original.thread)
                surface.show(Receipt(style: .email, title: "Sent to \(to.shown)", detail: subject))
                return ["sent": true, "to": .string(to.shown)]
            }
        case .write:
            guard let to = Mail.Address.parse(ask.to ?? "") else {
                throw AccountError.invalid("write needs to: an email address. find_contacts gives a contact's.")
            }
            let subject = ask.subject ?? ""
            let draft = Outgoing(service: .gmail, to: to.shown, subject: subject, replyingTo: nil, text: ask.text ?? "", account: account)
            return await publish(draft, call: call, on: surface) { words in
                try await mailbox.send(Mail.new(to: to, subject: subject, body: words), thread: nil)
                surface.show(Receipt(style: .email, title: "Sent to \(to.shown)", detail: subject))
                return ["sent": true, "to": .string(to.shown)]
            }
        }
    }

    // MARK: X

    private static func x(_ ask: Ask, call: ToolCall, on surface: ToolSurface, mailbox: Mailbox) async throws -> ToolOutput {
        guard let handle = mailbox.xHandle.map({ "@" + $0 }) else { throw AccountError.notConnected(service: "X") }
        switch ask.action {
        case .check, .feed:
            let posts: [XClient.Post]
            let title: String
            if let query = ask.query {
                posts = try await mailbox.search(query)
                title = "On X: \(query)"
            } else if ask.action == .feed {
                posts = try await mailbox.feed()
                title = "From people you follow"
            } else {
                posts = try await mailbox.mentions()
                title = posts.isEmpty ? "No new mentions" : "Mentions"
            }
            surface.show(Receipt(style: .x, title: title, detail: handle, rows: rows(posts.map { "@\($0.handle) · \($0.text)" })))
            return .json(["posts": .array(posts.map(Inbox.about))])
        case .read:
            let post = try await mailbox.post(ask.id ?? "")
            surface.show(Receipt(style: .x, title: post.author, detail: post.text))
            return .json(Inbox.about(post))
        case .reply:
            let post = try await mailbox.post(ask.id ?? "")
            let draft = Outgoing(service: .x, to: "@\(post.handle)", subject: nil, replyingTo: .init(from: post.author, text: post.text),
                                 text: ask.text ?? "", account: handle)
            return await publish(draft, call: call, on: surface) { words in
                let id = try await mailbox.publish(words, replyingTo: post.id)
                surface.show(Receipt(style: .x, title: "Replied to @\(post.handle)", detail: words))
                return ["posted": true, "id": .string(id)]
            }
        case .write:
            let draft = Outgoing(service: .x, to: nil, subject: nil, replyingTo: nil, text: ask.text ?? "", account: handle)
            return await publish(draft, call: call, on: surface) { words in
                let id = try await mailbox.publish(words, replyingTo: nil)
                surface.show(Receipt(style: .x, title: "Posted on X", detail: words))
                return ["posted": true, "id": .string(id)]
            }
        }
    }

    // MARK: Drafts

    /// Puts the draft in front of them and waits: what they approve goes out
    /// through `send`; otherwise she hears what they did instead.
    private static func publish(_ draft: Outgoing, call: ToolCall, on surface: ToolSurface,
                                send: (String) async throws -> [String: JSON]) async -> ToolOutput {
        switch await surface.ask(.outgoing(draft, id: call.callId)) {
        case .publish(let words):
            do {
                return .json(.object(try await send(words)))
            } catch let error as AccountError {
                return .failure("It didn't go out. \(error.message)")
            } catch {
                return .failure("It didn't go out: \(error.localizedDescription)")
            }
        case .spoken(let words):
            return .json(["sent": false, "answered_aloud": .string(words),
                          "note": .string("They spoke instead of pressing \(draft.action). Change the draft as they asked and call again, or let it go if they don't want it.")])
        default:
            return .json(["sent": false, "closed": true])
        }
    }

    private static func rows(_ lines: [String]) -> [Receipt.Row] {
        lines.prefix(3).enumerated().map { Receipt.Row(id: $0.offset, leading: "\($0.offset + 1)", text: String($0.element.prefix(90))) }
    }
}

/// What she's told of mail and posts: who, when, and the words, short and with
/// one-time codes left out.
nonisolated enum Inbox {
    static func about(_ message: Gmail.Message) -> JSON {
        var about: [String: JSON] = [
            "id": .string(message.id),
            "from": .string(message.from?.shown ?? "Someone"),
            "subject": .string(message.subject),
            "snippet": .string(clean(message.snippet, limit: 200)),
        ]
        if let date = message.date { about["when"] = .string(Spoken.moment(date)) }
        return .object(about)
    }

    static func whole(_ message: Gmail.Message) -> JSON {
        guard case .object(var about) = about(message) else { return .null }
        about["text"] = .string(clean(message.text.isEmpty ? message.snippet : message.text, limit: 3_000))
        about.removeValue(forKey: "snippet")
        return .object(about)
    }

    static func about(_ post: XClient.Post) -> JSON {
        var about: [String: JSON] = ["id": .string(post.id), "from": .string(post.author), "text": .string(clean(post.text, limit: 600))]
        if let date = post.when { about["when"] = .string(Spoken.moment(date)) }
        return .object(about)
    }

    /// `text` on fewer lines, its one-time codes left out, clipped to `limit`.
    static func clean(_ text: String, limit: Int) -> String {
        let words = withoutCodes(text).replacingOccurrences(of: #"\n{3,}"#, with: "\n\n", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return words.count > limit ? String(words.prefix(limit - 1)) + "…" : words
    }

    static let codePlaceholder = "[code left out]"

    /// A run of four to eight digits near a word for a one-time code ("code",
    /// "passcode", "OTP", "PIN"): it's no one's to read aloud.
    static func withoutCodes(_ text: String) -> String {
        let after = #"(?i)\b(?:code|passcode|otp|pin)\b[^.\n\d]{0,40}?\b(\d{4,8})\b"#
        let before = #"(?i)\b(\d{4,8})\b(?=[^.\n\d]{0,40}?\b(?:is your|code|passcode|otp)\b)"#
        var out = text
        for pattern in [after, before] {
            guard let regex = try? NSRegularExpression(pattern: pattern) else { continue }
            for match in regex.matches(in: out, range: NSRange(out.startIndex..., in: out)).reversed() {
                if let range = Range(match.range(at: 1), in: out) { out.replaceSubrange(range, with: codePlaceholder) }
            }
        }
        return out
    }
}
