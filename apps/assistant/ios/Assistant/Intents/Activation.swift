import AppIntents

/// The side button. On iPhone in Japan a person can choose a voice assistant
/// other than Siri for press and hold (Settings, Side Button), and the system
/// runs this intent to call it up. It needs Apple's
/// com.apple.developer.side-button-access.allow entitlement
/// (Config/Signing.xcconfig.example says how to sign with it); without it the
/// intent is simply never offered there.
///
/// The side button always opens the app: the schema requires
/// `supportedModes = .foreground`, which the App Intents build step enforces.
/// The Action button's control is the one that can keep her in the island.
@AppIntent(schema: .assistant.activate)
nonisolated struct ActivatePersonaIntent {
    static let supportedModes: IntentModes = .foreground

    func perform() async throws -> some IntentResult {
        // The system expects voice at once: the summon starts her session and the microphone.
        await IntentHub.shared.handle(.summon(.sideButton))
        return .result()
    }
}

/// Siri's phrases and the Shortcuts app: "Talk to Mira", and the Action button's Shortcut choice.
struct PersonaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: TalkToPersonaIntent(),
            phrases: [
                "Talk to \(.applicationName)",
                "Ask \(.applicationName)",
                "Call up \(.applicationName)",
            ],
            shortTitle: "Talk to Mira",
            systemImageName: "person.wave.2.fill"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .grayBlue
}
