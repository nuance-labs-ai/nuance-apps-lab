import Foundation

/// A refusal from the token server or the Nuance API. `code` is the API's own, such as `capacity_unavailable`.
nonisolated struct APIError: Error, Sendable, Equatable {
    let status: Int?
    let code: String?
    let detail: String?
    let retryAfter: Double?

    /// Capacity is short: the same start may be tried again shortly.
    var isCapacity: Bool { ["busy", "capacity_unavailable", "unavailable"].contains(code ?? "") }

    static func from(status: Int, body: JSON?, retryHeader: String?) -> APIError {
        let error = body?["error"]
        let code = body?["code"]?.string ?? error?["code"]?.string
        let detail = body?["detail"]?.string ?? error?.string ?? error?["message"]?.string
        let retry = body?["retry_after_seconds"]?.double ?? error?["retry_after_seconds"]?.double ?? retryHeader.flatMap(Double.init)
        return APIError(status: status, code: code, detail: detail, retryAfter: retry.flatMap { $0 > 0 ? $0 : nil })
    }
}

/// A session token from the assistant's token server: one conversation, started within 60 seconds.
nonisolated struct MintedSession: Sendable, Equatable {
    let token: String
    let host: URL
    /// The interface it was minted on. Its events ride the room's data topic of the same name:
    /// `nuance_live`, unless the mint answers with another name.
    var interface: String = Wire.topic
}

/// The assistant's token server (`apps/assistant/server.mjs`), which holds the API key.
/// The phone sends only who is asking and its time zone.
nonisolated struct TokenServer: Sendable {
    let base: URL
    let secret: String?

    private func request(_ path: String, method: String, body: JSON? = nil) -> URLRequest {
        var request = URLRequest(url: base.appending(path: path))
        request.httpMethod = method
        request.timeoutInterval = 25
        if let secret, !secret.isEmpty { request.setValue(secret, forHTTPHeaderField: "x-assistant-secret") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = body.data
        }
        return request
    }

    func mint(endUserId: String, timezone: String) async throws -> MintedSession {
        let asking: JSON = ["endUserId": .string(endUserId), "timezone": .string(timezone)]
        let (data, response) = try await URLSession.shared.data(for: request("nuance-live-session", method: "POST", body: asking))
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        let body = JSON.parse(data)
        guard (200..<300).contains(status) else {
            throw APIError.from(status: status, body: body, retryHeader: http?.value(forHTTPHeaderField: "retry-after"))
        }
        guard let token = body?["token"]?.string, let host = body?["host"]?.string.flatMap(URL.init(string:)) else {
            throw APIError(status: status, code: "bad_mint", detail: "The token server answered without a token.", retryAfter: nil)
        }
        return MintedSession(token: token, host: host, interface: body?["interface"]?.string ?? Wire.topic)
    }

    /// Whether the server holds an API key. Throws when it can't be reached or refuses this app.
    func health() async throws -> Bool {
        let (data, response) = try await URLSession.shared.data(for: request("health", method: "GET"))
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw APIError.from(status: status, body: JSON.parse(data), retryHeader: nil) }
        return JSON.parse(data)?["key"]?.bool ?? false
    }
}

/// The conversation routes a session token opens: create it, follow its events, give it back.
nonisolated struct ConversationAPI: Sendable {
    let host: URL
    let token: String

    private func call(_ method: String, _ path: String, body: JSON? = nil, timeout: TimeInterval = 20) async throws -> JSON {
        let base = host.absoluteString.hasSuffix("/") ? String(host.absoluteString.dropLast()) : host.absoluteString
        guard let url = URL(string: base + path) else {
            throw APIError(status: nil, code: "bad_host", detail: "The API host isn't a URL.", retryAfter: nil)
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = body.data
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        let parsed = JSON.parse(data)
        guard (200..<300).contains(status) else {
            throw APIError.from(status: status, body: parsed, retryHeader: http?.value(forHTTPHeaderField: "retry-after"))
        }
        return parsed ?? [:]
    }

    /// `POST /conversation`: she reads the date and time in `timezone`.
    func create(timezone: String) async throws -> String {
        let answer = try await call("POST", "/conversation", body: ["timezone": .string(timezone)])
        guard let id = answer["id"]?.string else {
            throw APIError(status: nil, code: "bad_conversation", detail: "The conversation came back without an id.", retryAfter: nil)
        }
        return id
    }

    /// One long poll of the events route. Keeping one open keeps the conversation alive.
    func events(_ id: String, after: Int) async throws -> [JSON] {
        try await call("GET", "/conversation/\(id)/events?after=\(after)", timeout: 90)["events"]?.array ?? []
    }

    /// Gives an unstarted conversation's place back at once.
    func abandon(_ id: String) async {
        _ = try? await call("POST", "/conversation/\(id)/abandon", timeout: 5)
    }
}
