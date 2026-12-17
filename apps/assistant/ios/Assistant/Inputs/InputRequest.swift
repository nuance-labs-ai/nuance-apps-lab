import Foundation

/// One control she asked to show, read from an `ask` call and checked,
/// so a card never has to guess: every field has its final value here.
nonisolated struct InputRequest: Identifiable, Equatable, Sendable {
    nonisolated enum Kind: String, CaseIterable, Sendable {
        case choice
        case multiChoice = "multi_choice"
        case text, number, slider, date, time
        case dateTime = "date_time"
        case duration, confirm, contact, photo, location, rating
        /// A recipe laid out to use, from `show_recipe`: never one of `ask`'s kinds.
        case recipe
        /// A reply or a post waiting for Send, from `inbox`: never one of `ask`'s kinds.
        case outgoing

        /// Whether `ask` may ask for it.
        var offeredByAsk: Bool { self != .recipe && self != .outgoing }
    }

    nonisolated struct Option: Identifiable, Equatable, Sendable {
        /// Its place in the list, from 0.
        let id: Int
        let label: String
        let detail: String?
    }

    /// The tool call's id: one request per call.
    let id: String
    let kind: Kind
    let title: String
    let detail: String?
    let options: [Option]
    /// The draft for `text`; what she is about to do, for `confirm`.
    let text: String
    /// The starting number for number, slider, rating and duration (seconds).
    let number: Double
    /// The starting day and time for date, time and date_time.
    let date: Date
    let range: ClosedRange<Double>
    let step: Double
    let unit: String?
    /// The button's word.
    let action: String
    /// What a `recipe` shows.
    var recipe: Recipe? = nil
    /// What an `outgoing` sends, and where.
    var outgoing: Outgoing? = nil

    static let maxOptions = 6

    /// Reads an `ask` call's arguments. A failure's message goes back as the call's result, for her to fix the call.
    static func read(_ arguments: JSON, id: String, now: Date = .now, calendar: Calendar = .current) -> Result<InputRequest, ToolFailure> {
        let asked = Kind.allCases.filter(\.offeredByAsk).map(\.rawValue).joined(separator: ", ")
        guard let raw = arguments.text("kind") else {
            return .failure(ToolFailure("ask needs a kind: one of \(asked)."))
        }
        guard let kind = Kind(rawValue: raw), kind.offeredByAsk else {
            return .failure(ToolFailure("\(raw) isn't a kind ask draws. Use one of \(asked)."))
        }
        guard let title = arguments.text("title") else {
            return .failure(ToolFailure("ask needs a title: the question, under 60 characters."))
        }

        var options: [Option] = []
        for entry in arguments["options"]?.array ?? [] {
            guard let line = entry.string.map(Self.trimmed), !line.isEmpty else { continue }
            let parts = line.components(separatedBy: " | ")
            let label = Self.clip(parts[0].trimmingCharacters(in: .whitespaces), 48)
            let detail = parts.count > 1 ? Self.clip(parts.dropFirst().joined(separator: " | ").trimmingCharacters(in: .whitespaces), 72) : nil
            guard !label.isEmpty, !options.contains(where: { $0.label == label && $0.detail == detail }) else { continue }
            options.append(Option(id: options.count, label: label, detail: detail?.isEmpty == true ? nil : detail))
            if options.count == maxOptions { break }
        }
        if [.choice, .multiChoice].contains(kind), options.count < 2 {
            return .failure(ToolFailure("A \(kind.rawValue) needs 2 to 6 options, each a label, optionally followed by ' | ' and a detail."))
        }

        let defaults = Self.defaults(for: kind)
        var low = arguments.number("min") ?? defaults.range.lowerBound
        var high = arguments.number("max") ?? defaults.range.upperBound
        if kind == .rating { (low, high) = (1, 5) }
        if kind == .duration { (low, high) = (defaults.range.lowerBound, defaults.range.upperBound) }
        if high <= low { high = low + max(1, defaults.step) }
        let step = max(kind == .number ? 1 : 0.01, arguments.number("step") ?? defaults.step)
        let start = arguments.number("value") ?? defaults.value(low, high)
        // A rating starts with no stars; everything else starts inside its range.
        let number = kind == .rating ? min(max(start.rounded(), 0), high) : min(max(start, low), high)

        let draft = arguments.text("text").map { clip($0, 1_000) } ?? ""
        let action = arguments.text("action").map { clip($0, 16) } ?? (kind == .confirm ? "Confirm" : "Done")

        return .success(InputRequest(
            id: id,
            kind: kind,
            title: clip(title, 80),
            detail: arguments.text("detail").map { clip($0, 120) },
            options: options,
            text: draft,
            number: number,
            date: arguments.text("value").flatMap(ISODates.parse) ?? Self.startDate(kind, now: now, calendar: calendar),
            range: low...high,
            step: step,
            unit: arguments.text("unit").map { clip($0, 16) },
            action: action
        ))
    }

    /// A recipe to show, from a `show_recipe` call: answered by starting its timer, aloud, or by closing it.
    static func recipe(_ recipe: Recipe, id: String) -> InputRequest {
        InputRequest(id: id, kind: .recipe, title: recipe.title, detail: nil, options: [], text: "", number: 0,
                     date: .now, range: 0...1, step: 1, unit: nil, action: "Start", recipe: recipe)
    }

    static func outgoing(_ draft: Outgoing, id: String) -> InputRequest {
        InputRequest(id: id, kind: .outgoing, title: draft.title, detail: nil, options: [], text: draft.text, number: 0,
                     date: .now, range: 0...1, step: 1, unit: nil, action: draft.action, outgoing: draft)
    }

    nonisolated private struct Defaults {
        let range: ClosedRange<Double>
        let step: Double
        let value: (Double, Double) -> Double
    }

    private static func defaults(for kind: Kind) -> Defaults {
        switch kind {
        case .number: Defaults(range: 1...20, step: 1) { low, _ in low }
        case .slider: Defaults(range: 0...100, step: 1) { low, high in (low + high) / 2 }
        case .rating: Defaults(range: 1...5, step: 1) { _, _ in 0 }
        case .duration: Defaults(range: 60...86_400, step: 60) { _, _ in 300 }
        default: Defaults(range: 0...1, step: 1) { low, _ in low }
        }
    }

    /// The next quarter hour, or today for a day alone.
    static func startDate(_ kind: Kind, now: Date, calendar: Calendar) -> Date {
        if kind == .date { return calendar.startOfDay(for: now) }
        let minute = calendar.wholeMinute(now)
        let past = calendar.component(.minute, from: minute) % 15
        return calendar.date(byAdding: .minute, value: 15 - past, to: minute) ?? minute
    }

    private static func trimmed(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func clip(_ text: String, _ limit: Int) -> String {
        text.count > limit ? String(text.prefix(limit - 1)) + "…" : text
    }
}

nonisolated extension Calendar {
    /// The minute a date falls in, with no seconds.
    func wholeMinute(_ date: Date) -> Date {
        self.date(from: dateComponents([.era, .year, .month, .day, .hour, .minute], from: date)) ?? date
    }
}

/// A call she should fix; the message is written for her.
nonisolated struct ToolFailure: Error, Equatable, Sendable {
    let message: String
    init(_ message: String) { self.message = message }
    var output: ToolOutput { .failure(message) }
}

/// ISO 8601 as her tool calls write it: with or without an offset, seconds or a time.
nonisolated enum ISODates {
    static func parse(_ text: String) -> Date? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        for options: ISO8601DateFormatter.Options in [[.withInternetDateTime, .withFractionalSeconds], [.withInternetDateTime]] {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = options
            if let date = formatter.date(from: text) { return date }
        }
        // Without an offset, the phone's own zone.
        for format in ["yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd"] {
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.timeZone = .current
            formatter.dateFormat = format
            if let date = formatter.date(from: text) { return date }
        }
        return nil
    }

    /// Local time with its offset, as a tool result gives it: 2026-11-08T09:00:00-08:00.
    static func string(_ date: Date, zone: TimeZone = .current) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = zone
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.string(from: date)
    }

    /// A day alone: 2026-11-08.
    static func day(_ date: Date, zone: TimeZone = .current) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.timeZone = zone
        formatter.formatOptions = [.withFullDate]
        return formatter.string(from: date)
    }
}

nonisolated extension JSON {
    /// A non-empty string field, trimmed.
    func text(_ key: String) -> String? {
        guard let value = self[key]?.string?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
        return value
    }

    /// A number field, or a string that holds one.
    func number(_ key: String) -> Double? {
        if let value = self[key]?.double, value.isFinite { return value }
        if let text = text(key), let value = Double(text), value.isFinite { return value }
        return nil
    }
}
