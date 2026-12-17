import AuthenticationServices
import Foundation
import Observation
import UIKit

/// The person's own Gmail and X, connected in Settings and read by `inbox`.
/// Their keys and sign-ins stay in this phone's Keychain: none of it goes to
/// the token server or to her, only what the accounts hold, when she reads it.
@MainActor @Observable
final class Accounts {
    static let shared: Accounts = {
        #if DEBUG
        // `-personaAccounts <url>`: both accounts from a stand-in server, kept apart from real ones.
        if let base = LaunchOptions.current.accounts {
            return Accounts(vault: Vault(service: "ai.nuancelabs.assistant.accounts.standin"), google: .standIn(base), xBase: base)
        }
        #endif
        return Accounts()
    }()

    /// The Gmail address signed in; nil while Gmail isn't connected.
    private(set) var gmail: String?
    /// The X handle the keys belong to; nil while X isn't connected.
    private(set) var x: String?
    /// The OAuth client ID pasted in Settings, kept for the next sign-in.
    private(set) var googleClientID: String

    @ObservationIgnored private let vault: Vault
    @ObservationIgnored private let google: Google.Endpoints
    @ObservationIgnored private let xBase: URL
    @ObservationIgnored private var access: Google.Tokens?
    @ObservationIgnored private var signIn: SignIn?

    private enum Key {
        static let clientID = "google.clientID", refresh = "google.refresh", address = "gmail.address"
        static let consumerKey = "x.consumerKey", consumerSecret = "x.consumerSecret", token = "x.token", tokenSecret = "x.tokenSecret"
        static let handle = "x.handle", user = "x.user"
    }

    init(vault: Vault = .accounts, google: Google.Endpoints = .google, xBase: URL = URL(string: "https://api.x.com")!) {
        self.vault = vault
        self.google = google
        self.xBase = xBase
        googleClientID = vault.string(Key.clientID) ?? ""
        gmail = vault.string(Key.refresh) == nil ? nil : vault.string(Key.address)
        x = vault.string(Key.token) == nil ? nil : vault.string(Key.handle)
    }

    // MARK: Gmail

    /// Signs in on Google's page with the pasted client ID, and keeps the account.
    func connectGmail(clientID: String) async throws {
        let clientID = clientID.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Google.isClientID(clientID) else {
            throw AccountError.invalid("That isn't an iOS client ID. It ends in .apps.googleusercontent.com.")
        }
        let account = Google(clientID: clientID, endpoints: google)
        let pkce = PKCE.make()
        let state = UUID().uuidString
        let session = SignIn()
        signIn = session
        defer { signIn = nil }
        let callback = try await session.run(account.signInURL(pkce, state: state), scheme: account.scheme)
        let tokens = try await account.tokens(code: Google.code(from: callback, state: state), pkce: pkce)
        guard let refresh = tokens.refresh else { throw AccountError.invalid("Google gave no refresh token. Sign in again.") }
        let address = try await Gmail(token: tokens.access, base: google.gmail).profile()
        vault.set(clientID, for: Key.clientID)
        vault.set(refresh, for: Key.refresh)
        vault.set(address, for: Key.address)
        googleClientID = clientID
        access = tokens
        gmail = address
        Log.line("gmail connected")
    }

    func disconnectGmail() {
        vault.set(nil, for: Key.refresh)
        vault.set(nil, for: Key.address)
        access = nil
        gmail = nil
        Log.line("gmail disconnected")
    }

    /// Gmail with a working access token, refreshed when the last one is ending.
    func gmailClient() async throws -> Gmail {
        guard gmail != nil, let refresh = vault.string(Key.refresh) else { throw AccountError.notConnected(service: "Gmail") }
        if let access, access.expires > .now { return Gmail(token: access.access, base: google.gmail) }
        let fresh: Google.Tokens
        do {
            fresh = try await Google(clientID: googleClientID, endpoints: google).refreshed(refresh)
        } catch AccountError.refused(_, let status, _) where status == 400 || status == 401 {
            // Revoked, or a test app's week is up: only signing in again helps.
            throw AccountError.refused(service: "Gmail", status: 401, said: nil)
        }
        if let rotated = fresh.refresh { vault.set(rotated, for: Key.refresh) }
        access = fresh
        return Gmail(token: fresh.access, base: google.gmail)
    }

    // MARK: X

    /// Checks the four keys with X, then keeps them.
    func connectX(_ keys: OAuth1) async throws {
        let user = try await XClient(keys: keys, base: xBase).me()
        vault.set(keys.consumerKey, for: Key.consumerKey)
        vault.set(keys.consumerSecret, for: Key.consumerSecret)
        vault.set(keys.token, for: Key.token)
        vault.set(keys.tokenSecret, for: Key.tokenSecret)
        vault.set(user.handle, for: Key.handle)
        vault.set(user.id, for: Key.user)
        x = user.handle
        Log.line("x connected")
    }

    func disconnectX() {
        for key in [Key.consumerKey, Key.consumerSecret, Key.token, Key.tokenSecret, Key.handle, Key.user] { vault.set(nil, for: key) }
        x = nil
        Log.line("x disconnected")
    }

    /// X signed with the kept keys, and the account's id.
    func xClient() throws -> (client: XClient, user: String) {
        guard x != nil, let consumerKey = vault.string(Key.consumerKey), let consumerSecret = vault.string(Key.consumerSecret),
              let token = vault.string(Key.token), let tokenSecret = vault.string(Key.tokenSecret), let user = vault.string(Key.user)
        else { throw AccountError.notConnected(service: "X") }
        let keys = OAuth1(consumerKey: consumerKey, consumerSecret: consumerSecret, token: token, tokenSecret: tokenSecret)
        return (XClient(keys: keys, base: xBase), user)
    }
}

extension Accounts: Mailbox {
    var gmailAddress: String? { gmail }
    var xHandle: String? { x }

    func emails(_ query: String, max: Int) async throws -> [Gmail.Message] {
        let client = try await gmailClient()
        return try await client.messages(try await client.list(query, max: max))
    }

    func email(_ id: String, full: Bool) async throws -> Gmail.Message {
        try await gmailClient().message(id, full: full)
    }

    func send(_ email: String, thread: String?) async throws {
        try await gmailClient().send(email, thread: thread)
    }

    func mentions() async throws -> [XClient.Post] {
        let (client, user) = try xClient()
        return try await client.mentions(of: user)
    }

    func feed() async throws -> [XClient.Post] {
        let (client, user) = try xClient()
        return try await client.feed(of: user)
    }

    func search(_ query: String) async throws -> [XClient.Post] {
        try await xClient().client.search(query)
    }

    func post(_ id: String) async throws -> XClient.Post {
        try await xClient().client.post(id)
    }

    func publish(_ text: String, replyingTo: String?) async throws -> String {
        try await xClient().client.publish(text, replyingTo: replyingTo)
    }
}

/// One sign-in on a service's own page, in the system's browser sheet.
final class SignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    /// The address the page sent the app back to.
    func run(_ url: URL, scheme: String) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: url, callback: .customScheme(scheme)) { callback, error in
                if let callback {
                    continuation.resume(returning: callback)
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    continuation.resume(throwing: AccountError.cancelled)
                } else {
                    continuation.resume(throwing: AccountError.invalid("The sign-in couldn't finish: \(error?.localizedDescription ?? "no reason given")."))
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() {
                continuation.resume(throwing: AccountError.invalid("The sign-in page couldn't open."))
            }
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }
}
