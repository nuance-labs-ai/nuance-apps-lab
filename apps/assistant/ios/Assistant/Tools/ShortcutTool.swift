import UIKit

/// `run_shortcut`: one of the person's own Shortcuts, run by its name, and what
/// it gave back.
enum ShortcutTool {
    static func run(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let name = arguments.text("name")?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else {
            return .failure("run_shortcut needs the shortcut's name, exactly as it is in their Shortcuts app.")
        }
        switch await ShortcutRunner.shared.run(name, input: arguments.text("input")) {
        case .done(let output):
            surface.show(Receipt(style: .shortcut, title: name, detail: output.map { InputRequest.clip($0, 90) } ?? "Ran"))
            var result: [String: JSON] = ["ran": .string(name)]
            if let output { result["output"] = .string(output) }
            return .json(.object(result))
        case .cancelled:
            return .failure("They stopped \(name) before it finished.")
        case .failed(let problem):
            return .failure("\(name) didn't run: \(problem).")
        }
    }
}

/// Runs the person's shortcuts in the Shortcuts app, which comes back to her
/// app through an x-callback-url, with the shortcut's output when it has one.
/// A run waits for the callback that carries its own random id.
@MainActor
final class ShortcutRunner {
    static let shared = ShortcutRunner()

    enum Outcome: Equatable, Sendable {
        case done(output: String?)
        case cancelled
        case failed(String)
    }

    /// A shortcut that hasn't come back by then is given up on.
    static let patience: Duration = .seconds(120)
    /// A shortcut's output past this is left out.
    nonisolated static let outputChars = 4_000

    private var waiting: [String: CheckedContinuation<Outcome, Never>] = [:]

    /// Opens Shortcuts on `name`, with `input` as its text, and returns how it ended.
    func run(_ name: String, input: String?) async -> Outcome {
        let id = UUID().uuidString
        guard let url = Self.url(name: name, input: input, run: id) else { return .failed("its name couldn't go in a link") }
        Log.line("running a shortcut")
        return await withCheckedContinuation { continuation in
            waiting[id] = continuation
            UIApplication.shared.open(url) { [weak self] opened in
                if !opened { self?.finish(id, .failed("the Shortcuts app didn't open")) }
            }
            Task { [weak self] in
                try? await Task.sleep(for: Self.patience)
                // The first time a shortcut gives something back to an app, iOS asks the person to allow it.
                self?.finish(id, .failed("it didn't come back within two minutes. If Shortcuts asked whether to allow its output, they can choose Always Allow and ask again"))
            }
        }
    }

    /// Shortcuts coming back to her app, from a run's x-success, x-cancel or x-error.
    func finish(_ url: URL) {
        guard let (id, outcome) = Self.read(url) else { return }
        finish(id, outcome)
    }

    private func finish(_ id: String, _ outcome: Outcome) {
        guard let continuation = waiting.removeValue(forKey: id) else { return }
        Log.line("shortcut \(outcome.word)")
        continuation.resume(returning: outcome)
    }

    /// The link that runs `name` with `input` as text, coming back to her app however it ends.
    nonisolated static func url(name: String, input: String?, run id: String) -> URL? {
        func back(_ outcome: String) -> String { "\(PersonaLinks.scheme)://shortcut?run=\(encode(id))&outcome=\(outcome)" }
        var pairs = [("name", name)]
        if let input { pairs += [("input", "text"), ("text", input)] }
        pairs += [("x-success", back("done")), ("x-cancel", back("cancelled")), ("x-error", back("failed"))]
        return URL(string: "shortcuts://x-callback-url/run-shortcut?" + pairs.map { "\($0.0)=\(encode($0.1))" }.joined(separator: "&"))
    }

    /// The run and how it ended, from Shortcuts' callback; nil for any other link.
    /// Shortcuts adds `result` to x-success and `errorMessage` to x-error.
    nonisolated static func read(_ url: URL) -> (id: String, outcome: Outcome)? {
        guard url.host() == "shortcut", let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let id = items.first(where: { $0.name == "run" })?.value else { return nil }
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        switch value("outcome") {
        case "done":
            let output = value("result")?.trimmingCharacters(in: .whitespacesAndNewlines)
            return (id, .done(output: output.flatMap { $0.isEmpty ? nil : String($0.prefix(outputChars)) }))
        case "cancelled":
            return (id, .cancelled)
        default:
            return (id, .failed(value("errorMessage") ?? "Shortcuts said it failed"))
        }
    }

    /// A value percent-encoded for a query, `&`, `=`, `+`, `?` and `/` included, so one link can ride inside another.
    nonisolated static func encode(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
    }

    nonisolated private static let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
}

private extension ShortcutRunner.Outcome {
    var word: String {
        switch self {
        case .done: "done"
        case .cancelled: "cancelled"
        case .failed: "failed"
        }
    }
}
