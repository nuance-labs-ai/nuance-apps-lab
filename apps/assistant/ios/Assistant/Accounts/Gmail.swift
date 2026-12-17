import Foundation

/// Gmail's API for the signed-in account: its newest mail, one message in
/// full, and sending, a reply in its thread or a new email.
nonisolated struct Gmail: Sendable {
    let token: String
    var base = Google.Endpoints.google.gmail

    struct Message: Equatable, Sendable {
        let id: String
        let thread: String
        var from: Mail.Address?
        var replyTo: Mail.Address?
        var subject: String
        var date: Date?
        var snippet: String
        /// The body as plain text, without the earlier mail it quotes; empty until read in full.
        var text = ""
        /// Its Message-ID and References headers, which a reply carries on.
        var messageID: String?
        var references: String?
    }

    func profile() async throws -> String {
        let body = try await get("gmail/v1/users/me/profile")
        guard let address = body["emailAddress"]?.string else { throw AccountError.invalid("Gmail didn't say whose account it is.") }
        return address
    }

    /// The ids of the newest messages a Gmail search finds.
    func list(_ query: String, max: Int) async throws -> [String] {
        let body = try await get("gmail/v1/users/me/messages", [.init(name: "q", value: query), .init(name: "maxResults", value: String(max))])
        return (body["messages"]?.array ?? []).compactMap { $0["id"]?.string }
    }

    /// One message: its headers and snippet, and with `full` its body.
    func message(_ id: String, full: Bool = false) async throws -> Message {
        var items = [URLQueryItem(name: "format", value: full ? "full" : "metadata")]
        if !full {
            items += ["From", "Reply-To", "Subject", "Message-ID", "References"].map { URLQueryItem(name: "metadataHeaders", value: $0) }
        }
        guard let message = Self.read(try await get("gmail/v1/users/me/messages/\(id)", items)) else {
            throw AccountError.invalid("That email couldn't be read.")
        }
        return message
    }

    /// Several messages at once, newest first, as `list` gave their ids.
    func messages(_ ids: [String]) async throws -> [Message] {
        try await withThrowingTaskGroup(of: (Int, Message).self) { group in
            for (index, id) in ids.enumerated() {
                group.addTask { (index, try await message(id)) }
            }
            var found: [(Int, Message)] = []
            for try await item in group { found.append(item) }
            return found.sorted { $0.0 < $1.0 }.map(\.1)
        }
    }

    /// Sends an RFC 2822 email, in `thread` when it answers one.
    func send(_ email: String, thread: String?) async throws {
        var request = URLRequest(url: base.appending(path: "gmail/v1/users/me/messages/send"), timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: JSON] = ["raw": .string(Data(email.utf8).base64URL)]
        if let thread { body["threadId"] = .string(thread) }
        request.httpBody = Data(JSON.object(body).text.utf8)
        _ = try await API.json(request, service: "Gmail")
    }

    /// A message as the API gives it, in either format.
    static func read(_ body: JSON) -> Message? {
        guard let id = body["id"]?.string else { return nil }
        let payload = body["payload"] ?? [:]
        let headers = Mail.headers(payload)
        var message = Message(
            id: id,
            thread: body["threadId"]?.string ?? id,
            from: headers["from"].flatMap(Mail.Address.parse),
            replyTo: headers["reply-to"].flatMap(Mail.Address.parse),
            subject: headers["subject"].map(Mail.decodeHeader) ?? "",
            date: body["internalDate"]?.string.flatMap(Double.init).map { Date(timeIntervalSince1970: $0 / 1_000) },
            snippet: WebPage.decode(body["snippet"]?.string ?? ""),
            messageID: headers["message-id"],
            references: headers["references"]
        )
        message.text = Mail.ownWords(Mail.body(payload))
        return message
    }

    private func get(_ path: String, _ items: [URLQueryItem] = []) async throws -> JSON {
        var url = URLComponents(url: base.appending(path: path), resolvingAgainstBaseURL: false)!
        if !items.isEmpty { url.queryItems = items }
        var request = URLRequest(url: url.url!, timeoutInterval: 15)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return try await API.json(request, service: "Gmail")
    }
}

/// Email as text: addresses, headers, bodies, and the messages she sends.
nonisolated enum Mail {
    struct Address: Equatable, Sendable {
        let name: String?
        let email: String

        var shown: String { name ?? email }

        /// "Alex Rivera <alex@example.com>", "\"Rivera, Alex\" <alex@example.com>" or "alex@example.com".
        static func parse(_ header: String) -> Address? {
            let text = header.trimmingCharacters(in: .whitespaces)
            if let open = text.lastIndex(of: "<"), let close = text.lastIndex(of: ">"), open < close {
                let email = text[text.index(after: open)..<close].trimmingCharacters(in: .whitespaces)
                let name = text[..<open].trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: "\""))
                guard email.contains("@") else { return nil }
                return Address(name: name.isEmpty ? nil : decodeHeader(name), email: email)
            }
            return text.contains("@") && !text.contains(" ") ? Address(name: nil, email: text) : nil
        }

        /// As a header writes it, its name encoded when it isn't plain.
        var header: String { name.map { "\(encodeHeader($0, phrase: true)) <\(email)>" } ?? email }
    }

    /// A payload's headers by lower-case name.
    static func headers(_ payload: JSON) -> [String: String] {
        var headers: [String: String] = [:]
        for header in payload["headers"]?.array ?? [] {
            if let name = header["name"]?.string?.lowercased(), let value = header["value"]?.string, headers[name] == nil {
                headers[name] = value
            }
        }
        return headers
    }

    /// The body as text: the first text/plain part, else the first HTML part's words.
    static func body(_ payload: JSON) -> String {
        if let plain = part(payload, "text/plain") { return plain }
        if let html = part(payload, "text/html") { return WebPage(html: html).text }
        return ""
    }

    private static func part(_ payload: JSON, _ type: String) -> String? {
        if payload["mimeType"]?.string?.lowercased() == type, let data = payload["body"]?["data"]?.string, let bytes = Data(base64URL: data) {
            return String(data: bytes, encoding: .utf8) ?? String(data: bytes, encoding: .isoLatin1)
        }
        for child in payload["parts"]?.array ?? [] {
            if let found = part(child, type) { return found }
        }
        return nil
    }

    /// What an email says itself: the earlier mail it quotes ("On … wrote:", lines
    /// beginning ">") and its signature left out, blank lines kept to one.
    static func ownWords(_ text: String) -> String {
        var body = text.replacingOccurrences(of: "\r\n", with: "\n")
        if let quote = body.range(of: #"(?m)^On [^\n]*(\n[^\n]*)?wrote:\s*$"#, options: .regularExpression) {
            body = String(body[..<quote.lowerBound])
        }
        var kept: [String] = []
        for line in body.components(separatedBy: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed == "--" || trimmed == "-- " || trimmed.hasPrefix("-----Original Message") || trimmed.hasPrefix("________________") { break }
            if trimmed.hasPrefix(">") { continue }
            if trimmed.isEmpty, kept.last?.isEmpty ?? true { continue }
            kept.append(trimmed)
        }
        return kept.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A reply to `message`: to whoever it asks replies to go to, with "Re:" once
    /// before its subject, threaded under it.
    static func reply(to message: Gmail.Message, body: String) -> String? {
        guard let to = message.replyTo ?? message.from else { return nil }
        let subject = message.subject.lowercased().hasPrefix("re:") ? message.subject : "Re: " + message.subject
        var headers = ["To: \(to.header)", "Subject: \(encodeHeader(subject))"]
        if let id = message.messageID {
            headers.append("In-Reply-To: \(id)")
            headers.append("References: \([message.references, id].compactMap { $0 }.joined(separator: " "))")
        }
        return compose(headers, body)
    }

    static func new(to: Address, subject: String, body: String) -> String {
        compose(["To: \(to.header)", "Subject: \(encodeHeader(subject))"], body)
    }

    private static func compose(_ headers: [String], _ body: String) -> String {
        let encoded = Data(body.utf8).base64EncodedString(options: [.lineLength76Characters, .endLineWithCarriageReturn, .endLineWithLineFeed])
        return (headers + ["MIME-Version: 1.0", "Content-Type: text/plain; charset=\"UTF-8\"", "Content-Transfer-Encoding: base64", "", encoded])
            .joined(separator: "\r\n")
    }

    /// A header value on one line: plain ASCII as it is (quoted when a name holds
    /// punctuation), anything else as an RFC 2047 encoded word.
    static func encodeHeader(_ text: String, phrase: Bool = false) -> String {
        let line = text.replacingOccurrences(of: "\r", with: " ").replacingOccurrences(of: "\n", with: " ")
        guard line.allSatisfy(\.isASCII) else { return "=?UTF-8?B?\(Data(line.utf8).base64EncodedString())?=" }
        guard phrase, line.contains(where: { ",;:<>@\"()[]".contains($0) }) else { return line }
        return "\"" + line.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
    }

    /// A header with its RFC 2047 encoded words ("=?UTF-8?B?…?=", "=?UTF-8?Q?…?=") read.
    static func decodeHeader(_ header: String) -> String {
        guard header.contains("=?") else { return header }
        // Space between two encoded words is not part of the text.
        let text = header.replacingOccurrences(of: #"\?=\s+=\?"#, with: "?==?", options: .regularExpression)
        let pattern = #"=\?([^?]+)\?([BbQq])\?([^?]*)\?="#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return header }
        var out = text
        for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let whole = Range(match.range, in: out), let kind = Range(match.range(at: 2), in: text),
                  let payload = Range(match.range(at: 3), in: text) else { continue }
            let data: Data?
            if text[kind].uppercased() == "B" {
                data = Data(base64Encoded: String(text[payload]))
            } else {
                let spaced = text[payload].replacingOccurrences(of: "_", with: " ")
                data = spaced.replacingOccurrences(of: "=", with: "%").removingPercentEncoding.map { Data($0.utf8) }
            }
            if let data, let decoded = String(data: data, encoding: .utf8) { out.replaceSubrange(whole, with: decoded) }
        }
        return out
    }
}
