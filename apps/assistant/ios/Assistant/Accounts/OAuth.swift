import CryptoKit
import Foundation
import Security

/// OAuth 1.0a request signing (HMAC-SHA1), as X signs requests made as one
/// account: the four keys from its developer app.
nonisolated struct OAuth1: Equatable, Sendable {
    let consumerKey, consumerSecret, token, tokenSecret: String

    /// The Authorization header for a request. `parameters` are its query's; a
    /// JSON body isn't signed.
    func header(method: String, url: URL, parameters: [String: String] = [:],
                nonce: String = UUID().uuidString.replacingOccurrences(of: "-", with: ""),
                timestamp: Int = Int(Date().timeIntervalSince1970)) -> String {
        var oauth = [
            "oauth_consumer_key": consumerKey,
            "oauth_nonce": nonce,
            "oauth_signature_method": "HMAC-SHA1",
            "oauth_timestamp": String(timestamp),
            "oauth_token": token,
            "oauth_version": "1.0",
        ]
        oauth["oauth_signature"] = signature(method: method, url: url, parameters: parameters.merging(oauth) { query, _ in query })
        return "OAuth " + oauth.sorted { $0.key < $1.key }.map { "\(Self.encode($0.key))=\"\(Self.encode($0.value))\"" }.joined(separator: ", ")
    }

    /// The signature of a request's method, its URL without the query, and every
    /// parameter, signed with the two secrets.
    func signature(method: String, url: URL, parameters: [String: String]) -> String {
        var bare = URLComponents(url: url, resolvingAgainstBaseURL: false)
        bare?.query = nil
        let pairs: [(key: String, value: String)] = parameters.map { (key: Self.encode($0.key), value: Self.encode($0.value)) }
        let sorted = pairs.sorted { first, second in
            first.key == second.key ? first.value < second.value : first.key < second.key
        }
        let joined = sorted.map { "\($0.key)=\($0.value)" }.joined(separator: "&")
        let address = bare?.url?.absoluteString ?? url.absoluteString
        let base = [method.uppercased(), Self.encode(address), Self.encode(joined)].joined(separator: "&")
        let key = SymmetricKey(data: Data((Self.encode(consumerSecret) + "&" + Self.encode(tokenSecret)).utf8))
        return Data(HMAC<Insecure.SHA1>.authenticationCode(for: Data(base.utf8), using: key)).base64EncodedString()
    }

    /// RFC 3986 percent-encoding: everything but letters, digits and - . _ ~.
    static func encode(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: unreserved) ?? text
    }

    private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
}

/// Proof Key for Code Exchange: the secret an app keeps through a sign-in, so
/// only it can turn the code it gets back into tokens.
nonisolated struct PKCE: Sendable {
    let verifier: String

    var challenge: String { Data(SHA256.hash(data: Data(verifier.utf8))).base64URL }

    static func make() -> PKCE {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return PKCE(verifier: Data(bytes).base64URL)
    }
}

/// Google's OAuth for an iOS client, which has no secret: the person signs in
/// on Google's page, and the code Google sends back becomes tokens.
nonisolated struct Google: Sendable {
    /// Where sign-in, tokens and Gmail are; one stand-in server for all three in tests.
    struct Endpoints: Equatable, Sendable {
        var auth: URL
        var token: URL
        var gmail: URL

        static let google = Endpoints(auth: URL(string: "https://accounts.google.com/o/oauth2/v2/auth")!,
                                      token: URL(string: "https://oauth2.googleapis.com/token")!,
                                      gmail: URL(string: "https://gmail.googleapis.com")!)

        static func standIn(_ base: URL) -> Endpoints {
            Endpoints(auth: base.appending(path: "o/oauth2/v2/auth"), token: base.appending(path: "token"), gmail: base)
        }
    }

    struct Tokens: Equatable, Sendable {
        let access: String
        let refresh: String?
        let expires: Date
    }

    /// Reading mail and sending it: nothing that deletes or changes it.
    static let scopes = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send"

    let clientID: String
    var endpoints = Endpoints.google

    /// Whether `text` is an iOS client ID: its number and key, then .apps.googleusercontent.com.
    static func isClientID(_ text: String) -> Bool {
        let parts = text.split(separator: ".")
        return text.hasSuffix(".apps.googleusercontent.com") && parts.count == 4 && parts[0].count > 8
            && parts[0].allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" }
    }

    /// The scheme Google sends an iOS client back to: its client ID reversed.
    var scheme: String { clientID.split(separator: ".").reversed().joined(separator: ".") }
    var redirect: String { scheme + ":/oauth2redirect" }

    func signInURL(_ pkce: PKCE, state: String) -> URL {
        var url = URLComponents(url: endpoints.auth, resolvingAgainstBaseURL: false)!
        url.queryItems = [
            .init(name: "client_id", value: clientID),
            .init(name: "redirect_uri", value: redirect),
            .init(name: "response_type", value: "code"),
            .init(name: "scope", value: Self.scopes),
            .init(name: "code_challenge", value: pkce.challenge),
            .init(name: "code_challenge_method", value: "S256"),
            .init(name: "state", value: state),
            // Asked every time, so Google always gives a refresh token.
            .init(name: "prompt", value: "consent"),
        ]
        return url.url!
    }

    /// The code from the page Google sent back, when its state is ours.
    static func code(from callback: URL, state: String) throws -> String {
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let error = items.first(where: { $0.name == "error" })?.value {
            throw error == "access_denied" ? AccountError.cancelled : AccountError.invalid("Google refused the sign-in: \(error).")
        }
        guard items.first(where: { $0.name == "state" })?.value == state,
              let code = items.first(where: { $0.name == "code" })?.value
        else { throw AccountError.invalid("Google's answer to the sign-in couldn't be read.") }
        return code
    }

    func tokens(code: String, pkce: PKCE) async throws -> Tokens {
        try await post([("code", code), ("client_id", clientID), ("redirect_uri", redirect),
                        ("grant_type", "authorization_code"), ("code_verifier", pkce.verifier)])
    }

    func refreshed(_ refresh: String) async throws -> Tokens {
        try await post([("refresh_token", refresh), ("client_id", clientID), ("grant_type", "refresh_token")])
    }

    private func post(_ fields: [(String, String)]) async throws -> Tokens {
        var request = URLRequest(url: endpoints.token, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = API.form(fields)
        let body = try await API.json(request, service: "Google")
        guard let access = body["access_token"]?.string else { throw AccountError.invalid("Google gave no access token.") }
        let lasts = body["expires_in"]?.double ?? 3_600
        return Tokens(access: access, refresh: body["refresh_token"]?.string, expires: .now.addingTimeInterval(lasts - 60))
    }
}
