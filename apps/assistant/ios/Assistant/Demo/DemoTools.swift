import Foundation

/// The demo's toolbox: `ask` is the real control, and everything else answers
/// from canned San Francisco data and shows its receipt without touching the
/// phone's calendar, contacts, messages or maps.
final class DemoTools: Toolbox {
    /// The demo's timers, which only its cards know.
    private let timers = TimerBook(store: nil)
    /// The demo's Gmail and X: made-up mail and posts, and nothing ever sent.
    private let mailbox = DemoMailbox()

    func run(_ call: ToolCall, on surface: ToolSurface) async -> ToolOutput {
        let arguments = call.arguments ?? [:]
        guard let tool = ToolName(rawValue: call.name) else { return .failure("There's no tool called \(call.name).") }
        if tool != .ask { try? await Task.sleep(for: .milliseconds(650)) }
        switch tool {
        case .ask:
            return await AskTool.run(call, on: surface)
        case .timer:
            return await Timers.run(arguments, surface: surface, live: false, book: timers)
        case .addReminder:
            if let items = arguments["items"]?.array?.compactMap(\.string), !items.isEmpty {
                let list = arguments.text("list") ?? "Groceries"
                surface.show(Receipt(style: .reminder, title: list, detail: "\(items.count) item\(items.count == 1 ? "" : "s") added"))
                return .json(["added": .number(Double(items.count)), "list": .string(list)])
            }
            let due = arguments.text("due").flatMap(ISODates.parse)
            surface.show(Receipt(style: .reminder, title: arguments.text("title") ?? "Reminder", detail: due.map { Spoken.moment($0) } ?? "Reminders"))
            return .json(["added": true])
        case .addEvent:
            let start = arguments.text("start").flatMap(ISODates.parse) ?? .now
            let place = arguments.text("location").map { " · \($0)" } ?? ""
            surface.show(Receipt(style: .event, title: arguments.text("title") ?? "Event", detail: Spoken.moment(start) + place))
            return .json(["added": true])
        case .readCalendar:
            let rows = Self.agenda.enumerated().map { Receipt.Row(id: $0.offset, leading: $0.element.0, text: $0.element.1) }
            surface.show(Receipt(style: .agenda, title: "Today", detail: "\(rows.count) events", rows: rows))
            return .json(["events": .array(Self.agenda.map { ["time": .string($0.0), "title": .string($0.1)] })])
        case .findContacts:
            return .json(["matches": [
                ["number": 1, "name": "Sam Rivera", "phones": ["mobile"], "emails": []],
                ["number": 2, "name": "Sam Okafor", "phones": ["work"], "emails": ["sam@okafor.studio"]],
            ]])
        case .sendMessage:
            surface.show(Receipt(style: .message, title: "Message to \(arguments.text("to") ?? "Sam")", detail: arguments.text("body") ?? "Sent"))
            return .json(["sent": true])
        case .call:
            surface.show(Receipt(style: .call, title: "Calling \(arguments.text("to") ?? "them")", detail: "In the demo, nothing is dialled"))
            return .json(["calling": true])
        case .findPlaces:
            let query = (arguments.text("query") ?? "").lowercased()
            let places = query.contains("coffee") || query.contains("cafe") ? Self.coffee : Self.italian
            return .json(["places": .array(places.enumerated().map { index, place in
                ["number": .number(Double(index + 1)), "name": .string(place.0), "distance": .string(place.1), "street": .string(place.2)]
            })])
        case .directions:
            let mode = arguments.text("mode") ?? "driving"
            surface.show(Receipt(style: .directions, title: arguments.text("destination") ?? "There", detail: "\(mode.capitalized) directions in Maps"))
            return .json(["opened": true])
        case .weather:
            let imperial = Locale.current.measurementSystem == .us
            let (now, high, low) = imperial ? (63, 66, 54) : (17, 19, 12)
            surface.show(Receipt(style: .weather, symbol: "cloud.sun.fill", title: "Partly cloudy",
                                 detail: "San Francisco\nH\u{00A0}\(high)°  L\u{00A0}\(low)°  ·  10% rain", figure: "\(now)°"))
            return .json(["place": "San Francisco", "now": ["temperature": .number(Double(now)), "conditions": "Partly cloudy"],
                          "today": ["high": .number(Double(high)), "low": .number(Double(low)), "rain_chance_percent": 10]])
        case .lookAtPicture:
            return PictureTool.run(on: surface)
        case .showRecipe:
            return await RecipeTool.run(call, on: surface, toolbox: self)
        case .inbox:
            return await InboxTool.run(call, on: surface, mailbox: mailbox)
        case .runShortcut:
            let name = arguments.text("name") ?? "Shortcut"
            surface.show(Receipt(style: .shortcut, title: name, detail: "In the demo, nothing runs"))
            return .json(["ran": .string(name)])
        case .browseWeb:
            // Nothing leaves the phone in the demo: one bridge stands for the web.
            let page = URL(string: "https://en.wikipedia.org/wiki/Golden_Gate_Bridge")!
            if arguments.text("url") != nil {
                surface.show(Receipt(style: .web, title: "Golden Gate Bridge", detail: "en.wikipedia.org", link: page))
                return .json(["url": .string(page.absoluteString), "title": "Golden Gate Bridge", "text": .string(Self.bridge)])
            }
            surface.show(Receipt(style: .web, title: arguments.text("query") ?? "Golden Gate Bridge", detail: "Looked up on Wikipedia and DuckDuckGo",
                                 rows: [.init(id: 0, leading: "1", text: "Golden Gate Bridge"), .init(id: 1, leading: "2", text: "Golden Gate")], link: page))
            return .json(["answer": .string(Self.bridge),
                          "results": [["title": "Golden Gate Bridge", "url": .string(page.absoluteString), "snippet": "Suspension bridge in San Francisco"]]])
        }
    }

    private static let bridge = "The Golden Gate Bridge is a suspension bridge spanning the Golden Gate, the strait between San Francisco Bay and the Pacific. It opened in 1937, and its main span is 1,280 meters."

    private static let italian = [
        ("Flour + Water", "0.6 mi", "2401 Harrison St"),
        ("Delfina", "0.9 mi", "3621 18th St"),
        ("Cotogna", "2.1 mi", "490 Pacific Ave"),
        ("Acquerello", "2.4 mi", "1722 Sacramento St"),
    ]

    private static let coffee = [
        ("Sightglass Coffee", "0.3 mi", "270 7th St"),
        ("Ritual Coffee Roasters", "0.5 mi", "1026 Valencia St"),
        ("Blue Bottle Coffee", "0.8 mi", "66 Mint St"),
    ]

    private static let agenda = [
        ("10:00 AM", "Stand-up"),
        ("12:30 PM", "Lunch with Priya"),
        ("4:00 PM", "Design review"),
    ]
}
