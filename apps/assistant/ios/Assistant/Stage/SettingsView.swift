import SwiftUI

/// Where her token server is, its secret, and live or the demo.
struct SettingsView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var server = ""
    @State private var secret = ""
    @State private var checking = false
    @State private var presence = CallStyle.presence

    var body: some View {
        @Bindable var app = app
        NavigationStack {
            Form {
                Section {
                    Picker("Conversations", selection: $app.settings.mode) {
                        Text("Automatic").tag(Settings.Mode.automatic)
                        Text("Live").tag(Settings.Mode.live)
                        Text("Demo").tag(Settings.Mode.demo)
                    }
                } footer: {
                    Text("Automatic is live when the token server answers, and the offline demo when it doesn't. The demo never touches your calendar, contacts, messages or maps.")
                }
                Section("Token server") {
                    TextField("http://127.0.0.1:8842", text: $server)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("App secret (when it listens beyond this Mac)", text: $secret)
                    Button {
                        save()
                        checking = true
                        Task {
                            await app.checkServer()
                            checking = false
                        }
                    } label: {
                        HStack {
                            Text("Check")
                            Spacer()
                            if checking {
                                ProgressView()
                            } else if let ready = app.serverReady {
                                Text(ready ? "Ready" : "Not reachable, or no key").foregroundStyle(ready ? .green : .secondary)
                            }
                        }
                    }
                }
                AccountsSection(accounts: .shared)
                Section {
                    Picker("A press shows", selection: $presence) {
                        Text("Island").tag(Presence.island)
                        Text("Island and live window").tag(Presence.window)
                        Text("Full screen").tag(Presence.screen)
                    }
                    .onChange(of: presence) { _, chosen in
                        UserDefaults.standard.set(chosen.rawValue, forKey: CallStyle.key)
                    }
                    LabeledContent("Action button", value: "Settings \u{203A} Action Button \u{203A} Controls")
                    LabeledContent("Home Screen", value: "the Talk to Mira widget")
                    LabeledContent("Siri", value: "\u{201C}Talk to Mira\u{201D}")
                    LabeledContent("Side button", value: "Settings \u{203A} Side Button")
                } header: {
                    Text("Calling her up")
                } footer: {
                    Text("For the Action button, the widget and Siri. Island: the Dynamic Island opens with her face and quick actions over whatever you\u{2019}re doing, and you stay where you are. Island and live window: her live face also floats over the Home Screen; Mira shows for a moment first, as iOS starts a floating window only from an app on screen. Full screen: her own screen. The side button always opens her full screen, as iOS requires.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        save()
                        dismiss()
                    }
                }
            }
        }
        .onAppear {
            server = app.settings.server.absoluteString
            secret = app.settings.secret
        }
    }

    private func save() {
        if let url = URL(string: server.trimmingCharacters(in: .whitespaces)), ["http", "https"].contains(url.scheme ?? "") {
            app.settings.server = url
        }
        app.settings.secret = secret.trimmingCharacters(in: .whitespaces)
    }
}
