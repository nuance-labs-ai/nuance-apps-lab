import SwiftUI

/// Settings › Accounts: Gmail through Google sign-in, X through its four keys.
struct AccountsSection: View {
    let accounts: Accounts

    var body: some View {
        Section {
            NavigationLink {
                GmailSettings(accounts: accounts)
            } label: {
                LabeledContent("Gmail", value: accounts.gmail ?? "Not connected")
            }
            NavigationLink {
                XSettings(accounts: accounts)
            } label: {
                LabeledContent("X", value: accounts.x.map { "@\($0)" } ?? "Not connected")
            }
        } header: {
            Text("Accounts")
        } footer: {
            Text("Mira reads your email and posts on X when you ask, and drafts replies that go out only when you press Send or Post. Your keys and sign-ins stay in this iPhone\u{2019}s Keychain.")
        }
    }
}

/// Gmail's page: the client ID to paste and Google's sign-in, or the account signed in.
struct GmailSettings: View {
    let accounts: Accounts
    @State private var clientID = ""
    @State private var working = false
    @State private var problem: String?

    var body: some View {
        Form {
            if let address = accounts.gmail {
                Section {
                    LabeledContent("Signed in as", value: address)
                } footer: {
                    Text("Mira can read your mail and send what you approve. She can\u{2019}t delete or change anything.")
                }
                Section {
                    Button("Disconnect Gmail", role: .destructive) { accounts.disconnectGmail() }
                }
            } else {
                Section {
                    TextField("OAuth client ID", text: $clientID, axis: .vertical)
                        .font(.system(.body, design: .monospaced))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier("google-client-id")
                    Button(action: connect) {
                        HStack {
                            Text("Sign in with Google")
                            Spacer()
                            if working { ProgressView() }
                        }
                    }
                    .disabled(working || !Google.isClientID(clientID.trimmingCharacters(in: .whitespacesAndNewlines)))
                } header: {
                    Text("Google sign-in")
                } footer: {
                    Text("Gmail needs your Google sign-in, not a key. In Google Cloud, turn on the Gmail API, add yourself as a test user on the OAuth consent screen, and make an OAuth client of type iOS for the bundle ID ai.nuancelabs.assistant. Paste its client ID here. While the app is in testing, Google signs you out after a week.")
                }
                if let problem {
                    Section { Text(problem).foregroundStyle(Brand.danger) }
                }
            }
        }
        .navigationTitle("Gmail")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if clientID.isEmpty { clientID = accounts.googleClientID } }
    }

    private func connect() {
        working = true
        problem = nil
        Task {
            do {
                try await accounts.connectGmail(clientID: clientID)
            } catch AccountError.cancelled {
                // They closed Google's page: nothing to say.
            } catch let error as AccountError {
                problem = error.message
            } catch {
                problem = error.localizedDescription
            }
            working = false
        }
    }
}

/// X's page: the four keys from the developer app, or the account they sign as.
struct XSettings: View {
    let accounts: Accounts
    @State private var consumerKey = ""
    @State private var consumerSecret = ""
    @State private var token = ""
    @State private var tokenSecret = ""
    @State private var working = false
    @State private var problem: String?

    private var keys: OAuth1 {
        func clean(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
        return OAuth1(consumerKey: clean(consumerKey), consumerSecret: clean(consumerSecret), token: clean(token), tokenSecret: clean(tokenSecret))
    }

    private var complete: Bool {
        ![keys.consumerKey, keys.consumerSecret, keys.token, keys.tokenSecret].contains(where: \.isEmpty)
    }

    var body: some View {
        Form {
            if let handle = accounts.x {
                Section {
                    LabeledContent("Connected as", value: "@\(handle)")
                } footer: {
                    Text("Mira can read posts that mention you and posts from people you follow, and post what you approve.")
                }
                Section {
                    Button("Disconnect X", role: .destructive) { accounts.disconnectX() }
                }
            } else {
                Section {
                    SecureField("API key", text: $consumerKey).accessibilityIdentifier("x-api-key")
                    SecureField("API key secret", text: $consumerSecret).accessibilityIdentifier("x-api-secret")
                    SecureField("Access token", text: $token).accessibilityIdentifier("x-access-token")
                    SecureField("Access token secret", text: $tokenSecret).accessibilityIdentifier("x-access-secret")
                } header: {
                    Text("Keys")
                } footer: {
                    Text("From your app in the X Developer Console, under Keys and tokens: its API key and secret, and an access token and secret made with Read and Write permission. Reading posts and posting use your app\u{2019}s X credits.")
                }
                Section {
                    Button(action: connect) {
                        HStack {
                            Text("Connect")
                            Spacer()
                            if working { ProgressView() }
                        }
                    }
                    .disabled(working || !complete)
                }
                if let problem {
                    Section { Text(problem).foregroundStyle(Brand.danger) }
                }
            }
        }
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .navigationTitle("X")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func connect() {
        working = true
        problem = nil
        let keys = keys
        Task {
            do {
                try await accounts.connectX(keys)
                consumerKey = ""
                consumerSecret = ""
                token = ""
                tokenSecret = ""
            } catch let error as AccountError {
                problem = error.message
            } catch {
                problem = error.localizedDescription
            }
            working = false
        }
    }
}
