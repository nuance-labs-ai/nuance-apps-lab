import AlarmKit
import Foundation

/// `timer`: the phone's countdown timers through AlarmKit, so they count down in
/// the Dynamic Island and on the Lock Screen and ring even when Mira is closed.
/// She starts them, and pauses, resumes or cancels the ones she started; their
/// cards follow, and a card goes once its timer is done. In the demo nothing
/// reaches AlarmKit and only the cards change.
enum Timers {
    enum Action: String, Sendable {
        case start, pause, resume, cancel, list
    }

    static func run(_ arguments: JSON, surface: ToolSurface, live: Bool, book: TimerBook) async -> ToolOutput {
        let action = arguments.text("action").flatMap { Action(rawValue: $0.lowercased()) } ?? .start
        switch action {
        case .start:
            return await start(arguments, surface: surface, live: live, book: book)
        case .list:
            book.reconcile(live: live)
            return .json(["timers": .array(book.entries.map(\.about))])
        case .pause, .resume, .cancel:
            book.reconcile(live: live)
            let id = arguments.text("timer_id").flatMap(UUID.init(uuidString:))
            guard let entry = id.flatMap(book.entry) ?? book.find(arguments.text("label")) else {
                if book.entries.isEmpty { return .failure("No timer of hers is running.") }
                return .failure("No timer is called \(arguments.text("label") ?? "that"). Running: \(book.entries.map(\.label).joined(separator: ", ")).")
            }
            return change(action, entry, surface: surface, live: live, book: book)
        }
    }

    private static func start(_ arguments: JSON, surface: ToolSurface, live: Bool, book: TimerBook) async -> ToolOutput {
        guard let seconds = arguments.number("seconds"), (1...86_400).contains(seconds) else {
            return .failure("Starting a timer needs seconds, from 1 to 86400.")
        }
        let label = arguments.text("label").map { InputRequest.clip($0, 30) } ?? "Timer"
        let id = UUID()
        if live {
            guard await allowed() else {
                return .failure("The person hasn't let Mira set timers. They can turn on Alarms in Settings, under Mira.")
            }
            do {
                let presentation = AlarmPresentation(
                    alert: AlarmPresentation.Alert(title: "\(label)"),
                    countdown: AlarmPresentation.Countdown(title: "\(label)", pauseButton: AlarmButton(text: "Pause", textColor: .white, systemImageName: "pause.fill")),
                    paused: AlarmPresentation.Paused(title: "Paused", resumeButton: AlarmButton(text: "Resume", textColor: .white, systemImageName: "play.fill"))
                )
                let attributes = AlarmAttributes(presentation: presentation, metadata: TimerMetadata(label: label), tintColor: Brand.amber)
                _ = try await AlarmManager.shared.schedule(id: id, configuration: .timer(duration: seconds, attributes: attributes))
            } catch {
                return .failure("The timer couldn't be set: \(error.localizedDescription)")
            }
        }
        let ends = Date.now.addingTimeInterval(seconds)
        book.add(TimerBook.Entry(id: id, label: label, length: seconds, ends: ends))
        surface.show(Receipt(style: .timer, title: label, detail: Spoken.duration(seconds), ends: ends, timer: id))
        return .json(["set": true, "label": .string(label), "seconds": .number(seconds), "ends": .string(ISODates.string(ends))])
    }

    /// Pauses, resumes or cancels one of her timers, on the phone and on its card.
    private static func change(_ action: Action, _ entry: TimerBook.Entry, surface: ToolSurface, live: Bool, book: TimerBook) -> ToolOutput {
        var entry = entry
        let label = JSON.string(entry.label)
        do {
            switch action {
            case .pause:
                guard let ends = entry.ends else { return .json(["paused": true, "label": label, "note": "It was already paused."]) }
                if live { try AlarmManager.shared.pause(id: entry.id) }
                entry.left = max(0, ends.timeIntervalSinceNow)
                entry.ends = nil
            case .resume:
                guard let left = entry.left else { return .json(["running": true, "label": label, "note": "It wasn't paused."]) }
                if live { try AlarmManager.shared.resume(id: entry.id) }
                entry.ends = .now.addingTimeInterval(left)
                entry.left = nil
            case .cancel:
                if live { try AlarmManager.shared.cancel(id: entry.id) }
                book.remove(entry.id)
                if let card = surface.receipts.first(where: { $0.timer == entry.id }) { surface.withdraw(card.id) }
                return .json(["cancelled": true, "label": label])
            case .start, .list:
                return .failure("That isn't a change to a timer.")
            }
        } catch {
            return .failure("The \(entry.label) timer couldn't be changed: \(error.localizedDescription)")
        }
        book.put(entry)
        show(entry, on: surface)
        return .json(entry.about)
    }

    /// A timer's card as its timer stands: counting down, or paused with its time left.
    static func show(_ entry: TimerBook.Entry, on surface: ToolSurface) {
        guard var card = surface.receipts.first(where: { $0.timer == entry.id }) else { return }
        card.ends = entry.ends
        card.figure = entry.left.map { Recipe.clock($0 / 60) }
        card.detail = entry.left == nil ? Spoken.duration(entry.length) : "Paused"
        surface.update(card)
    }

    /// Whether Mira may set timers, asking the person the first time.
    static func allowed() async -> Bool {
        let manager = AlarmManager.shared
        if manager.authorizationState == .notDetermined { _ = try? await manager.requestAuthorization() }
        guard manager.authorizationState == .authorized else {
            Log.line("timers not allowed: \(manager.authorizationState)")
            return false
        }
        return true
    }
}

/// The timers she started, by AlarmKit id, with their labels and time left. The
/// live book is kept across conversations, so she can change a timer she set in
/// an earlier one; the demo's lives with its conversation.
@MainActor
final class TimerBook {
    static let shared = TimerBook(store: .standard)

    nonisolated struct Entry: Codable, Equatable, Sendable {
        let id: UUID
        let label: String
        /// How long it was set for.
        let length: TimeInterval
        /// When it rings, while it counts down.
        var ends: Date?
        /// What it has left, while it's paused.
        var left: TimeInterval?

        /// The entry as her tool reports it.
        var about: JSON {
            let running = ends != nil
            let seconds = running ? max(0, ends?.timeIntervalSinceNow ?? 0) : (left ?? 0)
            return ["label": .string(label), "state": .string(running ? "running" : "paused"), "seconds_left": .number(seconds.rounded())]
        }
    }

    private(set) var entries: [Entry] {
        didSet { save() }
    }
    private let store: UserDefaults?
    private static let key = "timerBook"

    init(store: UserDefaults?) {
        self.store = store
        entries = store?.data(forKey: Self.key).flatMap { try? JSONDecoder().decode([Entry].self, from: $0) } ?? []
    }

    func add(_ entry: Entry) { entries.append(entry) }

    func put(_ entry: Entry) {
        guard let index = entries.firstIndex(where: { $0.id == entry.id }) else { return }
        entries[index] = entry
    }

    func remove(_ id: UUID) { entries.removeAll { $0.id == id } }

    func entry(_ id: UUID) -> Entry? { entries.first { $0.id == id } }

    /// The timer called `label`, or the one most recently set when there's no label.
    func find(_ label: String?) -> Entry? {
        let wanted = label?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        guard !wanted.isEmpty else { return entries.last }
        return entries.last { $0.label.lowercased() == wanted }
            ?? entries.last { $0.label.lowercased().contains(wanted) || wanted.contains($0.label.lowercased()) }
    }

    /// Drops timers that have run out, and in the live book those the phone no longer has.
    func reconcile(live: Bool, now: Date = .now) {
        var kept = entries.filter { $0.left != nil || ($0.ends ?? .distantPast) > now }
        if live, let alarms = try? AlarmManager.shared.alarms {
            let ids = Set(alarms.map(\.id))
            kept = kept.filter { ids.contains($0.id) }
        }
        if kept != entries { entries = kept }
    }

    /// Follows a pause or a resume made on the Lock Screen or in the Dynamic Island.
    func follow(_ alarm: Alarm, now: Date = .now) -> Entry? {
        guard var entry = entry(alarm.id) else { return nil }
        switch alarm.state {
        case .paused where entry.ends != nil:
            entry.left = max(0, (entry.ends ?? now).timeIntervalSince(now))
            entry.ends = nil
        case .countdown where entry.left != nil:
            entry.ends = now.addingTimeInterval(entry.left ?? 0)
            entry.left = nil
        default:
            return nil
        }
        put(entry)
        return entry
    }

    private func save() {
        guard let store, let data = try? JSONEncoder().encode(entries) else { return }
        store.set(data, forKey: Self.key)
    }
}
