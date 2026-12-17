import Foundation

/// What the person gave a control: tapped, typed, picked, said aloud instead, or closed.
nonisolated enum InputAnswer: Equatable, Sendable {
    /// One option for a choice; any number for a multi_choice.
    case chose([InputRequest.Option])
    case text(String)
    case number(Double)
    case date(Date)
    case duration(TimeInterval)
    case confirmed(Bool)
    case contact(ContactPick)
    /// A JPEG, already sized for her.
    case photo(Data)
    case location(LocationPick)
    case rating(Int)
    /// A recipe's timer, started from its sheet: the step's place from 0 and its minutes.
    case startedTimer(step: Int, minutes: Double)
    /// They pressed Send or Post on a draft: its words as they left them.
    case publish(String)
    /// They answered by voice while the control was up.
    case spoken(String)
    case dismissed

    /// The tool result she reads.
    func output(for request: InputRequest, zone: TimeZone = .current) -> ToolOutput {
        switch self {
        case .chose(let options):
            if request.kind == .multiChoice { return .json(["chosen": .array(options.map { .string($0.label) })]) }
            guard let option = options.first else { return .json(["chosen": .null]) }
            var answer: [String: JSON] = ["chosen": .string(option.label), "number": .number(Double(option.id + 1))]
            if let detail = option.detail { answer["detail"] = .string(detail) }
            return .json(.object(answer))
        case .text(let words):
            return .json(["text": .string(words)])
        case .number(let value):
            var answer: [String: JSON] = ["value": .number(Self.rounded(value, step: request.step))]
            if let unit = request.unit { answer["unit"] = .string(unit) }
            return .json(.object(answer))
        case .date(let date):
            if request.kind == .date { return .json(["date": .string(ISODates.day(date, zone: zone)), "said": .string(Spoken.day(date, zone: zone))]) }
            return .json(["date_time": .string(ISODates.string(date, zone: zone)), "said": .string(Spoken.moment(date, zone: zone))])
        case .duration(let seconds):
            return .json(["seconds": .number(seconds.rounded()), "said": .string(Spoken.duration(seconds))])
        case .confirmed(let yes):
            return .json(["confirmed": .bool(yes)])
        case .contact(let contact):
            return .json(contact.json)
        case .photo(let jpeg):
            return .parts(text: #"{"photo":"attached: the picture below is what they chose to show you"}"#,
                          images: ["data:image/jpeg;base64," + jpeg.base64EncodedString()])
        case .location(let place):
            return .json(place.json)
        case .rating(let stars):
            return .json(["stars": .number(Double(stars))])
        case .startedTimer(let step, let minutes):
            return .json(["started_timer": ["step": .number(Double(step + 1)), "minutes": .number(minutes)]])
        case .publish(let words):
            return .json(["approved": true, "text": .string(words)])
        case .spoken(let words):
            return .json(["answered_aloud": .string(words)])
        case .dismissed:
            return .json(["dismissed": true])
        }
    }

    /// The answer as a line in the conversation, under her words: "Tomorrow, 9:00 AM".
    func caption(for request: InputRequest) -> String? {
        switch self {
        case .chose(let options):
            return options.isEmpty ? "None of them" : options.map(\.label).joined(separator: ", ")
        case .text(let words):
            return words
        case .number(let value):
            let shown = Self.rounded(value, step: request.step).formatted(.number.precision(.fractionLength(0...2)))
            return request.unit.map { "\(shown) \($0)" } ?? shown
        case .date(let date):
            return request.kind == .date ? Spoken.day(date) : Spoken.moment(date)
        case .duration(let seconds):
            return Spoken.duration(seconds)
        case .confirmed(let yes):
            return yes ? request.action : "Not now"
        case .contact(let contact):
            return contact.name
        case .photo:
            return "A photo"
        case .location(let place):
            return place.place ?? "My location"
        case .rating(let stars):
            return String(repeating: "★", count: stars)
        case .startedTimer(_, let minutes):
            return "Start the \(Recipe.amount(minutes))-minute timer"
        case .publish:
            return request.action
        case .spoken, .dismissed:
            return nil
        }
    }

    private static func rounded(_ value: Double, step: Double) -> Double {
        guard step > 0 else { return value }
        let rounded = (value / step).rounded() * step
        return (rounded * 100).rounded() / 100
    }
}

/// A contact the person picked.
nonisolated struct ContactPick: Equatable, Sendable {
    let name: String
    /// The kinds of phone they have, such as mobile or work; the numbers stay on the phone.
    let phones: [String]
    let emails: [String]

    var json: JSON {
        ["name": .string(name), "phones": .array(phones.map { .string($0) }), "emails": .array(emails.map { .string($0) })]
    }
}

/// Where the person is.
nonisolated struct LocationPick: Equatable, Sendable {
    let latitude: Double
    let longitude: Double
    /// A neighbourhood and city, when the phone could name it.
    let place: String?

    var json: JSON {
        var answer: [String: JSON] = ["latitude": .number((latitude * 10_000).rounded() / 10_000), "longitude": .number((longitude * 10_000).rounded() / 10_000)]
        if let place { answer["place"] = .string(place) }
        return .object(answer)
    }
}

/// Dates and lengths the way people say them, for captions and for her to read.
nonisolated enum Spoken {
    /// "Today, 7:30 PM", "Tomorrow, 9:00 AM", "Friday, 7:30 PM" or "Sat, Nov 21, 7:30 PM".
    static func moment(_ date: Date, zone: TimeZone = .current, now: Date = .now) -> String {
        "\(day(date, zone: zone, now: now, short: true)), \(time(date, zone: zone))"
    }

    static func time(_ date: Date, zone: TimeZone = .current) -> String {
        var style = Date.FormatStyle.dateTime.hour().minute()
        style.timeZone = zone
        return date.formatted(style)
    }

    /// "Today", "Tomorrow", a weekday within the week, else a date.
    static func day(_ date: Date, zone: TimeZone = .current, now: Date = .now, short: Bool = false) -> String {
        var calendar = Calendar.current
        calendar.timeZone = zone
        if calendar.isDate(date, inSameDayAs: now) { return "Today" }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(date, inSameDayAs: tomorrow) { return "Tomorrow" }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 99
        var style = Date.FormatStyle.dateTime
        style.timeZone = zone
        if (0..<7).contains(days) { return date.formatted(style.weekday(.wide)) }
        return short ? date.formatted(style.weekday(.abbreviated).month(.abbreviated).day()) : date.formatted(style.weekday(.wide).month(.wide).day())
    }

    /// "10 min", "1 hr 30 min", "45 sec".
    static func duration(_ seconds: TimeInterval) -> String {
        let total = Int(seconds.rounded())
        let hours = total / 3_600, minutes = (total % 3_600) / 60, rest = total % 60
        var parts: [String] = []
        if hours > 0 { parts.append("\(hours) hr") }
        if minutes > 0 { parts.append("\(minutes) min") }
        if rest > 0, hours == 0 { parts.append("\(rest) sec") }
        return parts.isEmpty ? "0 sec" : parts.joined(separator: " ")
    }
}

#if DEBUG
extension InputRequest {
    /// What a scripted run answers: the second option, the draft, the starting value, yes.
    var sampleAnswer: InputAnswer {
        switch kind {
        case .choice: .chose([options[min(1, options.count - 1)]])
        case .multiChoice: .chose(Array(options.prefix(2)))
        case .text: .text(text.isEmpty ? "Sounds good" : text)
        case .number, .slider: .number(number)
        case .date, .time, .dateTime: .date(date)
        case .duration: .duration(number)
        case .confirm: .confirmed(true)
        case .rating: .rating(4)
        case .recipe: recipe?.timedStep.map { .startedTimer(step: $0.index, minutes: $0.minutes) } ?? .dismissed
        // A scripted run never sends or posts: only a person's press does.
        case .outgoing: .dismissed
        case .contact, .photo, .location: .dismissed
        }
    }
}
#endif
