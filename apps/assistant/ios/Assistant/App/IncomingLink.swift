import Foundation

/// A link opened on the app's scheme, read into what it asks for. Any app or
/// web page can open one, so a link is never the person's own request: its
/// words are a draft for the composer, and its token server is an offer.
nonisolated enum IncomingLink: Equatable, Sendable {
    /// `talk`, or `talk?ask=…`: calls her up. `draft` is the link's words, for
    /// the composer; only the person's Send passes them to her.
    case talk(draft: String?)
    /// `open`: brings her out again.
    case open
    /// `end`: sends her back.
    case end
    /// `connect?server=…&secret=…`: a token server, for the person to accept.
    case connect(Connection)
    /// `shortcut?run=…`: Shortcuts coming back from a run, which `ShortcutRunner` reads.
    case shortcut

    /// A link's draft past this is cut short.
    static let draftChars = 300

    /// Nil for another scheme, and for a link the app has no use for.
    init?(_ url: URL) {
        guard url.scheme == PersonaLinks.scheme else { return nil }
        switch url.host() {
        case "talk":
            let words = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "ask" }?.value
            self = .talk(draft: words.flatMap(Self.draft))
        case "open":
            self = .open
        case "end":
            self = .end
        case "connect":
            guard let connection = Connection.from(url) else { return nil }
            self = .connect(connection)
        case "shortcut":
            self = .shortcut
        default:
            return nil
        }
    }

    /// A link's words as one line the person can read whole before sending:
    /// line breaks and runs of spaces become one space, characters that draw
    /// nothing are dropped, and the line stops at `draftChars`. Nil when
    /// nothing is left.
    static func draft(_ words: String) -> String? {
        let drawn = words.unicodeScalars.filter { scalar in
            let properties = scalar.properties
            if properties.isWhitespace { return true }
            return !properties.isDefaultIgnorableCodePoint && ![.control, .format].contains(properties.generalCategory)
        }
        let line = String(drawn).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return line.isEmpty ? nil : InputRequest.clip(line, draftChars)
    }
}
