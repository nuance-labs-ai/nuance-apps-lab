import Foundation

/// Why an account couldn't be used, in words for the tool result she reads and for Settings.
nonisolated enum AccountError: Error, Equatable, Sendable {
    case notConnected(service: String)
    /// The service answered with an error: its status and its own words.
    case refused(service: String, status: Int, said: String?)
    case unreachable(service: String)
    /// The person closed the sign-in.
    case cancelled
    case invalid(String)

    var message: String {
        switch self {
        case .notConnected(let service):
            "\(service) isn't connected yet. They can connect it in Mira's Settings, under Accounts."
        case .refused(let service, 401, _):
            "\(service) turned the request down: the sign-in or keys may have expired. They can connect it again in Mira's Settings."
        case .refused(let service, 429, _):
            "\(service) says there have been too many requests just now. Try again in a minute."
        case .refused(let service, let status, let said):
            "\(service) answered \(status)\(said.map { ": \($0)" } ?? ".")"
        case .unreachable(let service):
            "\(service) didn't answer just now."
        case .cancelled:
            "The sign-in was closed."
        case .invalid(let message):
            message
        }
    }
}

/// One request to an account's API, and its JSON answer.
nonisolated enum API {
    static func json(_ request: URLRequest, service: String) async throws -> JSON {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw AccountError.unreachable(service: service)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let body = JSON.parse(data)
        guard (200..<300).contains(status) else {
            throw AccountError.refused(service: service, status: status, said: said(body))
        }
        return body ?? [:]
    }

    /// What an error body says, in the shapes Google and X use.
    static func said(_ body: JSON?) -> String? {
        guard let body else { return nil }
        let words = body["error"]?["message"]?.string
            ?? body["error_description"]?.string
            ?? body["detail"]?.string
            ?? body["errors"]?.array?.first?["message"]?.string
            ?? body["title"]?.string
            ?? body["error"]?.string
        return words.map { String($0.prefix(200)) }
    }

    /// A form body, each value percent-encoded as RFC 3986 asks.
    static func form(_ fields: [(String, String)]) -> Data {
        Data(fields.map { "\(OAuth1.encode($0.0))=\(OAuth1.encode($0.1))" }.joined(separator: "&").utf8)
    }
}

nonisolated extension Data {
    /// Base64 with the URL's alphabet and no padding, as OAuth and Gmail write it.
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    init?(base64URL text: String) {
        var plain = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        plain += String(repeating: "=", count: (4 - plain.count % 4) % 4)
        self.init(base64Encoded: plain)
    }
}
