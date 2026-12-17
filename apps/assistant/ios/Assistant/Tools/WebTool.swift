import NaturalLanguage
import UIKit
import WebKit

/// `browse_web`: a look-up in Wikipedia and DuckDuckGo's instant answers, which
/// need no key, or a page opened: its words for her, and a picture of it for her
/// and on the person's screen.
enum WebTool {
    static func run(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        if let address = arguments.text("url") {
            guard let url = WebPage.address(address) else { return .failure("\(address) isn't a web address.") }
            return await read(url, surface: surface)
        }
        guard let query = arguments.text("query")?.trimmingCharacters(in: .whitespacesAndNewlines), !query.isEmpty else {
            return .failure("browse_web needs a query to look up, or a url to open.")
        }
        return await search(query, surface: surface)
    }

    private static func search(_ query: String, surface: ToolSurface) async -> ToolOutput {
        async let pages = WebSearch.wikipedia(query)
        async let instant = WebSearch.instant(query)
        let (found, quick) = await (pages, instant)
        var answer = quick.answer ?? quick.abstract
        if answer == nil, let top = found.first { answer = await WebSearch.summary(of: top.title) }
        let results = Array((found + quick.related).prefix(5))
        guard answer != nil || !results.isEmpty else {
            return .failure("Nothing came up for \(query) on Wikipedia or in DuckDuckGo's instant answers; it may be too new or too local for them.")
        }
        // The card gives what she found: the answer when there is one, else the first results.
        let rows: [Receipt.Row] = answer != nil ? [] : results.prefix(3).enumerated().map {
            .init(id: $0.offset, leading: "\($0.offset + 1)", text: $0.element.title)
        }
        surface.show(Receipt(style: .web, title: query, detail: answer.map(gist) ?? "Looked up on Wikipedia and DuckDuckGo",
                             rows: rows, link: quick.source ?? results.first?.url))
        var about: [String: JSON] = ["query": .string(query), "results": .array(results.map(\.about))]
        if let answer { about["answer"] = .string(answer) }
        if let source = quick.source { about["answer_source"] = .string(source.absoluteString) }
        return .json(.object(about))
    }

    /// An answer's first sentence, for its card, cut to about 180 characters.
    static func gist(_ text: String) -> String {
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = text
        let first = tokenizer.tokens(for: text.startIndex..<text.endIndex).first.map { String(text[$0]) } ?? text
        let sentence = first.trimmingCharacters(in: .whitespacesAndNewlines)
        guard sentence.count > 180 else { return sentence }
        return String(sentence.prefix(179)).trimmingCharacters(in: .whitespaces) + "…"
    }

    private static func read(_ url: URL, surface: ToolSurface) async -> ToolOutput {
        async let fetched = WebSearch.fetch(url, limit: 3_000_000)
        async let shot = PageCamera.snapshot(url)
        guard let (data, final) = await fetched else {
            _ = await shot
            return .failure("\(url.host() ?? url.absoluteString) didn't open.")
        }
        let page = WebPage(html: String(decoding: data, as: UTF8.self))
        let picture = await shot
        let host = final.host()?.replacingOccurrences(of: "www.", with: "") ?? final.absoluteString
        surface.show(Receipt(style: .web, title: page.title ?? host, detail: host, link: final, picture: picture))
        var about: [String: JSON] = ["url": .string(final.absoluteString), "text": .string(page.text)]
        if let title = page.title { about["title"] = .string(title) }
        if let description = page.description { about["description"] = .string(description) }
        let words = JSON.object(about)
        guard let picture, let jpeg = PictureTool.jpeg(picture, longSide: 1_100) else { return .json(words) }
        about["picture"] = "attached: the top of the page as the phone shows it"
        return .parts(text: JSON.object(about).text, images: ["data:image/jpeg;base64," + jpeg.base64EncodedString()])
    }
}

/// Look-ups that need no key: Wikipedia's search and page summaries, and
/// DuckDuckGo's instant answers. Each gives back nothing rather than failing.
nonisolated enum WebSearch {
    struct Result: Equatable, Sendable {
        let title: String
        let url: URL
        let snippet: String

        var about: JSON { ["title": .string(title), "url": .string(url.absoluteString), "snippet": .string(snippet)] }
    }

    struct Instant: Equatable, Sendable {
        var answer: String?
        var abstract: String?
        var source: URL?
        var related: [Result] = []
    }

    static let agent = "PersonaAssistant/0.1 (iOS prototype)"

    static func wikipedia(_ query: String) async -> [Result] {
        var url = URLComponents(string: "https://en.wikipedia.org/w/api.php")!
        url.queryItems = [.init(name: "action", value: "query"), .init(name: "list", value: "search"), .init(name: "srsearch", value: query),
                          .init(name: "srlimit", value: "5"), .init(name: "format", value: "json"), .init(name: "utf8", value: "1")]
        guard let (data, _) = await fetch(url.url!) else { return [] }
        return wikipedia(data)
    }

    static func wikipedia(_ data: Data) -> [Result] {
        guard let items = JSON.parse(data)?["query"]?["search"]?.array else { return [] }
        return items.compactMap { item in
            guard let title = item["title"]?.string, let url = page(title) else { return nil }
            return Result(title: title, url: url, snippet: WebPage.plain(item["snippet"]?.string ?? ""))
        }
    }

    /// A Wikipedia page's opening paragraph.
    static func summary(of title: String) async -> String? {
        guard let path = title.replacingOccurrences(of: " ", with: "_").addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "https://en.wikipedia.org/api/rest_v1/page/summary/" + path),
              let (data, _) = await fetch(url) else { return nil }
        return filled(JSON.parse(data)?["extract"]?.string)
    }

    static func instant(_ query: String) async -> Instant {
        var url = URLComponents(string: "https://api.duckduckgo.com/")!
        url.queryItems = [.init(name: "q", value: query), .init(name: "format", value: "json"), .init(name: "no_html", value: "1"),
                          .init(name: "skip_disambig", value: "1"), .init(name: "t", value: "persona-assistant")]
        guard let (data, _) = await fetch(url.url!) else { return Instant() }
        return instant(data)
    }

    static func instant(_ data: Data) -> Instant {
        guard let reply = JSON.parse(data) else { return Instant() }
        func text(_ key: String) -> String? { filled(reply[key]?.string) }
        var topics = reply["RelatedTopics"]?.array ?? []
        // Grouped topics hold their own list.
        topics = topics.flatMap { $0["Topics"]?.array ?? [$0] }
        let related = topics.compactMap { topic -> Result? in
            guard let words = topic["Text"]?.string, let link = topic["FirstURL"]?.string, let url = URL(string: link),
                  // A category ("Golden Gate Bridge Category") is DuckDuckGo's own list, not a page.
                  !url.path().hasPrefix("/c/")
            else { return nil }
            let title = words.components(separatedBy: " - ").first ?? words
            return Result(title: String(title.prefix(90)), url: url, snippet: words)
        }
        return Instant(answer: text("Answer") ?? text("Definition"), abstract: text("AbstractText"),
                       source: text("AbstractURL").flatMap(URL.init(string:)), related: Array(related.prefix(4)))
    }

    static func page(_ title: String) -> URL? {
        title.replacingOccurrences(of: " ", with: "_").addingPercentEncoding(withAllowedCharacters: .urlPathAllowed)
            .flatMap { URL(string: "https://en.wikipedia.org/wiki/" + $0) }
    }

    /// The page's bytes, up to `limit`, and where it ended up after redirects; nil when it didn't load.
    static func fetch(_ url: URL, limit: Int = 1_000_000) async -> (Data, URL)? {
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue(agent, forHTTPHeaderField: "User-Agent")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return nil }
        return (data.count > limit ? data.prefix(limit) : data, http.url ?? url)
    }
}

/// Words trimmed, or nil when there are none.
nonisolated private func filled(_ text: String?) -> String? {
    guard let trimmed = text?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
    return trimmed
}

/// A web page's title, description and readable words, from its HTML.
nonisolated struct WebPage {
    let title: String?
    let description: String?
    let text: String

    /// A page's words past this are left out.
    static let textChars = 8_000

    init(html: String) {
        title = filled(Self.first(#"<title[^>]*>([\s\S]*?)</title>"#, in: html).map(Self.plain))
        description = filled((Self.meta("description", in: html) ?? Self.meta("og:description", in: html)).map(Self.plain))
        var body = html
        for tag in ["head", "script", "style", "noscript", "svg", "template", "nav", "footer"] {
            body = body.replacingOccurrences(of: "<\(tag)\\b[\\s\\S]*?</\(tag)>", with: " ", options: [.regularExpression, .caseInsensitive])
        }
        body = body.replacingOccurrences(of: #"<(br|/p|/div|/li|/h[1-6]|/tr|/section|/article|/header|/blockquote)\b[^>]*>"#,
                                         with: "\n", options: [.regularExpression, .caseInsensitive])
        let words = Self.plain(body)
        text = words.count > Self.textChars ? String(words.prefix(Self.textChars)) + " [the rest is left out]" : words
    }

    /// Markup taken out, entities read and spaces collapsed, keeping its lines.
    static func plain(_ html: String) -> String {
        let stripped = decode(html.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression))
        return stripped.components(separatedBy: .newlines)
            .map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ")
                .replacingOccurrences(of: #" ([,.;:!?)])"#, with: "$1", options: .regularExpression)
                .replacingOccurrences(of: #"\( "#, with: "(", options: .regularExpression) }
            .filter { !$0.isEmpty }
            .joined(separator: "\n")
    }

    /// A web address from what someone said or wrote, with https added when it has no scheme.
    static func address(_ text: String) -> URL? {
        var written = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !written.contains("://") { written = "https://" + written }
        guard let url = URL(string: written), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = url.host(), host.contains(".") else { return nil }
        return url
    }

    private static func first(_ pattern: String, in html: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]),
              let match = regex.firstMatch(in: html, range: NSRange(html.startIndex..., in: html)),
              let range = Range(match.range(at: 1), in: html) else { return nil }
        return String(html[range])
    }

    private static func meta(_ name: String, in html: String) -> String? {
        first(#"<meta[^>]+(?:name|property)=["']\#(NSRegularExpression.escapedPattern(for: name))["'][^>]*content=["']([^"']*)["']"#, in: html)
            ?? first(#"<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']\#(NSRegularExpression.escapedPattern(for: name))["']"#, in: html)
    }

    private static let entities: [String: String] = ["amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "#39": "'", "nbsp": " ",
                                                     "mdash": "—", "ndash": "–", "hellip": "…", "rsquo": "’", "lsquo": "‘", "rdquo": "”", "ldquo": "“",
                                                     "copy": "©", "reg": "®", "trade": "™", "euro": "€", "pound": "£", "deg": "°", "middot": "·",
                                                     "bull": "•", "times": "×", "laquo": "«", "raquo": "»", "eacute": "é", "egrave": "è", "aacute": "á",
                                                     "agrave": "à", "iacute": "í", "oacute": "ó", "uacute": "ú", "ntilde": "ñ", "ccedil": "ç",
                                                     "auml": "ä", "ouml": "ö", "uuml": "ü"]

    /// `text` with its HTML entities read.
    static func decode(_ text: String) -> String {
        guard text.contains("&") else { return text }
        var out = ""
        var rest = Substring(text)
        while let amp = rest.firstIndex(of: "&") {
            out += rest[..<amp]
            let tail = rest[rest.index(after: amp)...]
            guard let semi = tail.prefix(10).firstIndex(of: ";") else {
                out += "&"
                rest = tail
                continue
            }
            let name = String(tail[..<semi])
            if let known = entities[name.lowercased()] {
                out += known
            } else if name.hasPrefix("#"), let code = name.dropFirst().lowercased().hasPrefix("x")
                        ? UInt32(name.dropFirst(2), radix: 16) : UInt32(name.dropFirst()),
                      let scalar = Unicode.Scalar(code) {
                out += String(Character(scalar))
            } else {
                out += "&" + name + ";"
            }
            rest = tail[tail.index(after: semi)...]
        }
        return out + rest
    }
}

/// A picture of a web page as a phone shows it: loaded in a web view the person
/// never sees, just off the window's edge, and taken once it has drawn.
@MainActor
final class PageCamera: NSObject, WKNavigationDelegate {
    private var loaded: CheckedContinuation<Bool, Never>?

    static func snapshot(_ url: URL, size: CGSize = CGSize(width: 390, height: 760), patience: Duration = .seconds(12)) async -> UIImage? {
        await PageCamera().take(url, size: size, patience: patience)
    }

    private func take(_ url: URL, size: CGSize, patience: Duration) async -> UIImage? {
        // A web view draws only inside a window.
        guard let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return nil }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: CGRect(origin: CGPoint(x: -20_000, y: 0), size: size), configuration: configuration)
        web.navigationDelegate = self
        window.addSubview(web)
        defer { web.removeFromSuperview() }
        web.load(URLRequest(url: url, timeoutInterval: 12))
        let finished = await withCheckedContinuation { continuation in
            loaded = continuation
            Task { [weak self] in
                try? await Task.sleep(for: patience)
                self?.settle(false)
            }
        }
        guard finished else { return nil }
        try? await Task.sleep(for: .milliseconds(700))
        let frame = WKSnapshotConfiguration()
        frame.rect = CGRect(origin: .zero, size: size)
        return try? await web.takeSnapshot(configuration: frame)
    }

    private func settle(_ finished: Bool) {
        loaded?.resume(returning: finished)
        loaded = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { settle(true) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { settle(false) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { settle(false) }
}
