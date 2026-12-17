import Foundation

/// What the person set, kept between launches: where her token server is, its
/// secret, and whether calls are live or the offline demo.
nonisolated struct Settings: Equatable, Sendable {
    nonisolated enum Mode: String, CaseIterable, Sendable {
        /// Live when the token server answers, the demo when it doesn't.
        case automatic
        case live
        case demo
    }

    static let defaultServer = URL(string: "http://127.0.0.1:8842")!

    var server: URL
    var secret: String
    var mode: Mode
    /// Who the person is to the token server: one id for this install.
    let endUserId: String

    nonisolated private enum Key {
        static let server = "server", secret = "secret", mode = "mode", endUser = "endUserId"
    }

    static func load(_ defaults: UserDefaults = .standard) -> Settings {
        let endUser = defaults.string(forKey: Key.endUser) ?? {
            let made = "assistant-" + UUID().uuidString.prefix(12).lowercased()
            defaults.set(made, forKey: Key.endUser)
            return made
        }()
        return Settings(
            server: defaults.string(forKey: Key.server).flatMap(URL.init(string:)) ?? defaultServer,
            secret: defaults.string(forKey: Key.secret) ?? "",
            mode: defaults.string(forKey: Key.mode).flatMap(Mode.init(rawValue:)) ?? .automatic,
            endUserId: endUser
        )
    }

    func save(_ defaults: UserDefaults = .standard) {
        defaults.set(server.absoluteString, forKey: Key.server)
        defaults.set(secret, forKey: Key.secret)
        defaults.set(mode.rawValue, forKey: Key.mode)
    }

    var tokenServer: TokenServer {
        TokenServer(base: server, secret: secret.isEmpty ? nil : secret)
    }
}

/// A token server a link offered, waiting for the person to accept it.
nonisolated struct Connection: Identifiable, Equatable, Sendable {
    let server: URL
    let secret: String
    var id: String { server.absoluteString }
    var host: String { server.host() ?? server.absoluteString }

    /// `ai.nuancelabs.assistant://connect?server=…&secret=…`, as the token server prints it.
    static func from(_ url: URL) -> Connection? {
        guard url.host() == "connect",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let server = items.first(where: { $0.name == "server" })?.value.flatMap(URL.init(string:)),
              ["http", "https"].contains(server.scheme ?? "")
        else { return nil }
        return Connection(server: server, secret: items.first { $0.name == "secret" }?.value ?? "")
    }
}

/// Debug launch arguments, for scripted runs and screenshots.
nonisolated struct LaunchOptions: Sendable {
    /// `-personaMode demo|live`: overrides the saved mode for this launch.
    var mode: Settings.Mode?
    /// `-personaDemo <scenario>`: the demo, called up at once, playing that request.
    var demo: String?
    /// `-personaSummon`: called up at launch, as if by the Action button.
    var summon = false
    /// `-personaPace <x>`: the demo's speed.
    var pace: Double = 1
    /// `-personaPreview <scene>`: a still scene for screenshots.
    var preview: String?
    /// `-personaServer <url>`: the token server for this launch.
    var server: URL?
    /// `-personaAutoAnswer <seconds>`: every control answers itself after that long, for scripted runs.
    var autoAnswer: Double?
    /// `-personaScript "a|b|@end"`: lines typed to her one at a time, each in a quiet moment after her reply.
    var script: [String] = []
    /// `-personaMuted`: the microphone starts muted, for a live check on a Mac's speakers.
    var muted = false
    /// `-personaShowcase "<request>"`: home for a moment, then she's called up and asked it,
    /// and sent back once she has answered: a whole visit, for a screen recording.
    var showcase: String?
    /// `-personaFold <seconds>`: once she's out, she folds back into the island after that long,
    /// as a swipe up does, for checking the fold without touching the screen.
    var fold: Double?
    /// `-personaPicture <path>`: called up at launch with that picture, as the "Talk to
    /// Mira About This" Shortcut calls her. A relative path is in the app's Documents.
    var picture: String?
    /// `-personaShare <path>`: once she's live, that file goes to her as the call bar's
    /// plus shares one. A relative path is in the app's Documents.
    var share: String?
    /// `-personaAccounts <url>`: Gmail's sign-in and API and X's API from one stand-in
    /// server there, with their own Keychain items, for scripted runs.
    var accounts: URL?

    static let current = LaunchOptions(arguments: ProcessInfo.processInfo.arguments)

    init(arguments: [String]) {
        func value(_ flag: String) -> String? {
            guard let index = arguments.firstIndex(of: flag), arguments.indices.contains(index + 1) else { return nil }
            return arguments[index + 1]
        }
        mode = value("-personaMode").flatMap(Settings.Mode.init(rawValue:))
        demo = value("-personaDemo")
        summon = arguments.contains("-personaSummon") || demo != nil
        pace = value("-personaPace").flatMap(Double.init) ?? 1
        preview = value("-personaPreview")
        server = value("-personaServer").flatMap(URL.init(string:))
        autoAnswer = value("-personaAutoAnswer").flatMap(Double.init)
        script = value("-personaScript").map { $0.components(separatedBy: "|").filter { !$0.isEmpty } } ?? []
        muted = arguments.contains("-personaMuted")
        showcase = value("-personaShowcase")
        fold = value("-personaFold").flatMap(Double.init)
        picture = value("-personaPicture")
        share = value("-personaShare")
        accounts = value("-personaAccounts").flatMap(URL.init(string:))
    }
}
