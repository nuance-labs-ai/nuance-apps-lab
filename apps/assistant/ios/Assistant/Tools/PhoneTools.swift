import AlarmKit
import Foundation

/// The live toolbox: every call does what it says on this phone.
final class PhoneTools: Toolbox {
    private let calendar = CalendarTools()
    private let places = PlaceTools()
    private var repeats = RepeatGuard()
    /// AlarmKit's changes to her timers, followed once she has set one.
    private var watching: Task<Void, Never>?

    deinit { watching?.cancel() }

    func run(_ call: ToolCall, on surface: ToolSurface) async -> ToolOutput {
        let arguments = call.arguments ?? [:]
        guard let tool = ToolName(rawValue: call.name) else { return .failure("There's no tool called \(call.name).") }
        // The same change asked for twice in a row is done once: a second task can repeat the first.
        if let earlier = repeats.earlier(tool, arguments) { return earlier }
        let output = await perform(tool, call, arguments, on: surface)
        repeats.remember(tool, arguments, output)
        return output
    }

    private func perform(_ tool: ToolName, _ call: ToolCall, _ arguments: JSON, on surface: ToolSurface) async -> ToolOutput {
        switch tool {
        case .ask: return await AskTool.run(call, on: surface)
        case .timer:
            watch(on: surface)
            return await Timers.run(arguments, surface: surface, live: true, book: .shared)
        case .addReminder:
            // With list and items, lines for one of their lists, such as Groceries.
            if arguments["items"]?.array?.isEmpty == false { return await calendar.addToList(arguments, surface: surface) }
            return await calendar.addReminder(arguments, surface: surface)
        case .addEvent: return await calendar.addEvent(arguments, surface: surface)
        case .readCalendar: return await calendar.read(arguments, surface: surface)
        case .findContacts: return await PeopleTools.find(arguments)
        case .sendMessage: return await PeopleTools.send(arguments, surface: surface)
        case .call: return await PeopleTools.call(arguments, surface: surface, places: places)
        case .findPlaces: return await places.find(arguments)
        case .directions: return await places.directions(arguments, surface: surface)
        case .weather: return await WeatherTool.run(arguments, surface: surface)
        case .lookAtPicture: return PictureTool.run(on: surface)
        case .showRecipe: return await RecipeTool.run(call, on: surface, toolbox: self)
        case .runShortcut: return await ShortcutTool.run(arguments, surface: surface)
        case .browseWeb: return await WebTool.run(arguments, surface: surface)
        case .inbox: return await InboxTool.run(call, on: surface, mailbox: Accounts.shared)
        }
    }

    /// Keeps her timers' cards in step with AlarmKit: a pause or a resume made on the
    /// Lock Screen shows on its card, and a timer stopped or cancelled there leaves the screen.
    private func watch(on surface: ToolSurface) {
        guard watching == nil else { return }
        watching = Task { [weak surface] in
            for await alarms in AlarmManager.shared.alarmUpdates {
                guard let surface, !Task.isCancelled else { return }
                let ids = Set(alarms.map(\.id))
                for card in surface.receipts {
                    guard let timer = card.timer else { continue }
                    if !ids.contains(timer) { surface.withdraw(card.id) }
                }
                for alarm in alarms {
                    if let changed = TimerBook.shared.follow(alarm) { Timers.show(changed, on: surface) }
                }
                TimerBook.shared.reconcile(live: true)
            }
        }
    }
}

/// Changes to the phone that a repeated call must not make twice: an event, a
/// reminder, a timer, a message, a call or a shortcut with the same essentials
/// within a minute and a half answers with what the first one did.
nonisolated struct RepeatGuard {
    static let window: TimeInterval = 90

    private var done: [(key: String, at: Date, output: ToolOutput)] = []

    /// What makes two calls the same change; nil for tools that change nothing.
    static func key(_ tool: ToolName, _ arguments: JSON) -> String? {
        func text(_ name: String) -> String { arguments.text(name)?.lowercased() ?? "" }
        switch tool {
        case .addEvent: return "event|\(text("title"))|\(arguments.text("start").flatMap(ISODates.parse)?.timeIntervalSince1970 ?? 0)"
        case .addReminder:
            if let items = arguments["items"]?.array, !items.isEmpty {
                return "list|\(text("list"))|\(items.compactMap(\.string).joined(separator: "\n").lowercased())"
            }
            return "reminder|\(text("title"))|\(arguments.text("due").flatMap(ISODates.parse)?.timeIntervalSince1970 ?? 0)"
        case .timer:
            // Starting one is a change; pausing, resuming and cancelling are asked for as they come.
            guard (arguments.text("action") ?? "start").lowercased() == "start" else { return nil }
            return "timer|\(text("label"))|\(arguments.number("seconds") ?? 0)"
        case .sendMessage: return "message|\(text("to"))|\(text("body"))"
        case .call: return "call|\(text("to"))|\(text("phone"))"
        case .runShortcut: return "shortcut|\(text("name"))|\(text("input"))"
        case .inbox:
            // A draft asked for twice in a row is shown once; reading is asked for as it comes.
            guard ["reply", "write"].contains(text("action")) else { return nil }
            return "inbox|\(text("service"))|\(text("action"))|\(text("id"))|\(text("text"))"
        default: return nil
        }
    }

    func earlier(_ tool: ToolName, _ arguments: JSON, now: Date = .now) -> ToolOutput? {
        guard let key = Self.key(tool, arguments),
              let match = done.last(where: { $0.key == key && now.timeIntervalSince($0.at) < Self.window })
        else { return nil }
        var earlier: JSON = .null
        if case .text(let text) = match.output { earlier = JSON.parse(text) ?? .null }
        return .json(["already_done": true, "note": "This was done a moment ago; nothing new was changed.", "earlier": earlier])
    }

    mutating func remember(_ tool: ToolName, _ arguments: JSON, _ output: ToolOutput, now: Date = .now) {
        guard let key = Self.key(tool, arguments), case .text(let text) = output, JSON.parse(text)?["error"] == nil else { return }
        done.removeAll { now.timeIntervalSince($0.at) >= Self.window }
        done.append((key, now, output))
    }
}
