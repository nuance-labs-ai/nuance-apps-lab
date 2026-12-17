import Foundation

/// One request the demo knows how to play: what the person says, and her side
/// of it as a live session would send it, step by step. Steps that depend on
/// an earlier answer read it from the memory.
struct DemoScenario: Identifiable {
    let id: String
    /// What the person says, as their words.
    let request: String
    /// The request as a short suggestion chip.
    let chip: String
    /// Words in a typed request that pick this scenario.
    let keywords: [String]
    let steps: [DemoStep]

    /// The scenario a typed request asks for, or nil.
    static func matching(_ text: String) -> DemoScenario? {
        let words = text.lowercased()
        return all.first { scenario in scenario.keywords.contains { words.contains($0) } }
    }

    static func named(_ id: String) -> DemoScenario? {
        all.first { $0.id == id }
    }
}

enum DemoStep {
    /// She says this.
    case say(String)
    /// She says what this makes of the answers so far.
    case sayFrom((DemoMemory) -> String)
    /// She calls a tool, with arguments from the answers so far.
    case call(String, (DemoMemory) -> JSON)
    case pause(Double)
}

/// What the demo's tools have answered in this scenario, by tool name, latest last.
struct DemoMemory {
    private(set) var outputs: [(name: String, value: JSON)] = []

    mutating func record(_ name: String, _ output: ToolOutput) {
        if case .text(let text) = output, let value = JSON.parse(text) { outputs.append((name, value)) }
        if case .parts(let text, _) = output, let value = JSON.parse(text) { outputs.append((name, value)) }
    }

    /// The latest answer from `name`, or the one `back` answers before it.
    func last(_ name: String, back: Int = 0) -> JSON? {
        let matching = outputs.filter { $0.name == name }
        guard matching.count > back else { return nil }
        return matching[matching.count - 1 - back].value
    }

    /// The latest `ask` was closed or answered some other way: the scenario stops there.
    var stopped: Bool {
        guard let ask = last("ask") else { return false }
        return ask["dismissed"] != nil || ask["answered_aloud"] != nil || ask["error"] != nil
    }
}

extension DemoScenario {
    /// In the order a typed request is matched: something shared first, as its words can
    /// name anything; a reply before the email it answers, and a post before reading X;
    /// a timer's pause or cancel before starting one; and the recipe's "have a look"
    /// before the photo's "look at".
    static let all: [DemoScenario] = [shared, shortcut, web, replyEmail, email, post, mentions, pause, cancel, reminder, dinner, message,
                                      timer, weather, recipe, photo, agenda, coffee]

    /// Their unread email, read from the demo's made-up inbox.
    static let email = DemoScenario(
        id: "email",
        request: "Check my email",
        chip: "Check my email",
        keywords: ["email", "inbox", "gmail"],
        steps: [
            .say("Let me look."),
            .call("inbox") { _ in ["service": "gmail", "action": "check"] },
            .say("Three unread. Alex asked about dinner Friday at seven, and Maya wants you to look at a draft before Thursday."),
        ]
    )

    /// A reply drafted and waiting for their Send.
    static let replyEmail = DemoScenario(
        id: "reply",
        request: "Reply to Alex that Friday works",
        chip: "Reply to Alex",
        keywords: ["reply", "write back", "answer alex"],
        steps: [
            .say("Here's a draft."),
            .call("inbox") { _ in
                ["service": "gmail", "action": "reply", "id": "demo-alex", "text": "Friday works! Go ahead and book it for 7, see you there."]
            },
            .sayFrom { memory in memory.last("inbox")?["sent"] == true ? "Sent. You're on for Friday." : "Okay, it's not sent." },
        ]
    )

    /// The posts that mention them on X.
    static let mentions = DemoScenario(
        id: "mentions",
        request: "What's new on X?",
        chip: "What's new on X",
        keywords: ["on x", "twitter", "mentions", "tweets"],
        steps: [
            .say("Checking X."),
            .call("inbox") { _ in ["service": "x", "action": "check"] },
            .say("Two mentions. Alex wants to know if the demo recording is up, and Maya asked about coffee Wednesday near Mint Plaza."),
        ]
    )

    /// A new post drafted and waiting for their Post.
    static let post = DemoScenario(
        id: "post",
        request: "Post on X that the recording is up",
        chip: "Post on X",
        keywords: ["post on x", "post that", "tweet that"],
        steps: [
            .say("Here's a draft."),
            .call("inbox") { _ in
                ["service": "x", "action": "write", "text": "The recording from yesterday's demo is up. Thanks to everyone who came!"]
            },
            .sayFrom { memory in memory.last("inbox")?["posted"] == true ? "Posted." : "Okay, it's not posted." },
        ]
    )
    /// The ones offered as chips. The recipe needs a picture called up with her, so it isn't one.
    static let chips: [DemoScenario] = [reminder, dinner, message, timer, weather, photo]

    private static func tomorrow(hour: Int, minute: Int = 0) -> String {
        let calendar = Calendar.current
        let day = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: .now)) ?? .now
        return ISODates.string(calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day) ?? day)
    }

    /// The coming Friday (next week's when today is Friday) at a time.
    private static func friday(hour: Int, minute: Int = 0) -> String {
        let calendar = Calendar.current
        var day = calendar.startOfDay(for: .now)
        repeat { day = calendar.date(byAdding: .day, value: 1, to: day) ?? day } while calendar.component(.weekday, from: day) != 6
        return ISODates.string(calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day) ?? day)
    }

    static let reminder = DemoScenario(
        id: "reminder",
        request: "Remind me to call Mom",
        chip: "Remind me to call Mom",
        keywords: ["remind"],
        steps: [
            .say("Sure."),
            .call("ask") { _ in ["kind": "date_time", "title": "When should I remind you?", "value": .string(tomorrow(hour: 9))] },
            .call("add_reminder") { memory in ["title": "Call Mom", "due": memory.last("ask")?["date_time"] ?? .null] },
            .sayFrom { memory in "Done. I'll remind you \(memory.last("ask")?["said"]?.string.map { Self.spokenMoment($0) } ?? "then")." },
        ]
    )

    static let dinner = DemoScenario(
        id: "dinner",
        request: "Find a quiet Italian place for Friday",
        chip: "Italian on Friday",
        keywords: ["dinner", "italian", "restaurant", "eat"],
        steps: [
            .say("Let me look."),
            .call("find_places") { _ in ["query": "quiet Italian restaurant"] },
            .call("ask") { memory in
                let places = memory.last("find_places")?["places"]?.array ?? []
                let options = places.prefix(4).map { place -> JSON in
                    .string("\(place["name"]?.string ?? "") | \(place["distance"]?.string ?? ""), \(place["street"]?.string ?? "")")
                }
                return ["kind": "choice", "title": "Which one sounds good?", "options": .array(options)]
            },
            .call("ask") { _ in ["kind": "number", "title": "How many people?", "value": "2", "min": 1, "max": 12, "unit": "people"] },
            .call("ask") { _ in ["kind": "time", "title": "What time on Friday?", "value": .string(friday(hour: 19, minute: 30))] },
            .call("add_event") { memory in
                let place = memory.last("ask", back: 2)?["chosen"]?.string ?? "dinner"
                let people = memory.last("ask", back: 1)?["value"]?.int ?? 2
                return ["title": .string("Dinner at \(place)"), "start": memory.last("ask")?["date_time"] ?? .string(friday(hour: 19, minute: 30)),
                        "location": .string(place), "notes": .string("Table for \(people)")]
            },
            .sayFrom { memory in
                let place = memory.last("ask", back: 2)?["chosen"]?.string ?? "dinner"
                let time = memory.last("ask")?["said"]?.string.map { Self.spokenMoment($0) } ?? "Friday"
                return "Done. Dinner at \(place), \(time), is on your calendar."
            },
        ]
    )

    static let message = DemoScenario(
        id: "message",
        request: "Tell Sam I'm running ten minutes late",
        chip: "Text Sam I'm late",
        keywords: ["text ", "message", "tell sam", "running late"],
        steps: [
            .say("On it."),
            .call("find_contacts") { _ in ["name": "Sam"] },
            .call("ask") { _ in ["kind": "choice", "title": "Which Sam?", "options": ["Sam Rivera | mobile", "Sam Okafor | work"]] },
            .call("ask") { _ in
                ["kind": "text", "title": "Here's your message", "text": "Hey! Running about ten minutes late, sorry. See you soon.", "action": "Send"]
            },
            .call("send_message") { memory in
                ["to": memory.last("ask", back: 1)?["chosen"] ?? "Sam", "body": memory.last("ask")?["text"] ?? ""]
            },
            .sayFrom { memory in "Sent to \(memory.last("ask", back: 1)?["chosen"]?.string ?? "Sam")." },
        ]
    )

    static let timer = DemoScenario(
        id: "timer",
        request: "Set a timer for the pasta",
        chip: "Pasta timer",
        keywords: ["timer", "pasta"],
        steps: [
            .say("Sure."),
            .call("ask") { _ in ["kind": "duration", "title": "How long for the pasta?", "value": "600"] },
            .call("timer") { memory in ["action": "start", "seconds": memory.last("ask")?["seconds"] ?? 600, "label": "Pasta"] },
            .sayFrom { memory in "\(memory.last("ask")?["said"]?.string.map { Self.spokenDuration($0) } ?? "Ten minutes") for the pasta, starting now." },
        ]
    )

    static let weather = DemoScenario(
        id: "weather",
        request: "Do I need an umbrella today?",
        chip: "Umbrella today?",
        keywords: ["umbrella", "weather", "rain"],
        steps: [
            .say("Let me check."),
            .call("weather") { _ in [:] },
            .say("No umbrella today. It's sixty\u{2011}three and partly cloudy, with only a one in ten chance of rain."),
        ]
    )

    /// A recipe from the screenshot they called her up with, laid out to cook from.
    static let recipe = DemoScenario(
        id: "recipe",
        request: "Help me cook this",
        chip: "Cook this",
        keywords: ["have a look", "recipe", "cook this"],
        steps: [
            .say("Let me have a look."),
            .call("look_at_picture") { _ in [:] },
            .say("Lemon pasta, nice. It's on your screen to cook from."),
            .call("show_recipe") { _ in [
                "title": "Lemon Pasta",
                "servings": 2,
                "ingredients": ["200 g | spaghetti", "2 | lemons, zest and juice", "40 g | butter", "50 g | parmesan"],
                "steps": ["Boil the spaghetti in salted water | 9", "Melt the butter with the lemon zest",
                          "Toss the pasta with the butter, lemon juice and parmesan"],
            ] },
            .sayFrom { memory in
                guard let minutes = memory.last("show_recipe")?["started_timer"]?.number("minutes") else { return "Okay. I'm here if you need me." }
                return "Your \(Recipe.amount(minutes))-minute timer is running. Salt the water well."
            },
        ]
    )

    /// A look-up on the web, which the demo answers with one bridge.
    static let web = DemoScenario(
        id: "web",
        request: "Look up the Golden Gate Bridge",
        chip: "Golden Gate Bridge",
        keywords: ["look up", "search the web", "on the web", "website"],
        steps: [
            .say("Let me look."),
            .call("browse_web") { _ in ["query": "Golden Gate Bridge"] },
            .say("It's the suspension bridge across the Golden Gate. It opened in 1937, with a main span of 1,280 meters."),
        ]
    )

    /// One of her timers paused, by its name.
    static let pause = DemoScenario(
        id: "pause",
        request: "Pause the pasta timer",
        chip: "Pause the timer",
        keywords: ["pause"],
        steps: [
            .call("timer") { _ in ["action": "pause", "label": "Pasta"] },
            .sayFrom { memory in memory.last("timer")?["error"] == nil ? "Paused." : "There's no pasta timer running." },
        ]
    )

    /// One of her timers cancelled, by its name.
    static let cancel = DemoScenario(
        id: "cancel",
        request: "Cancel the pasta timer",
        chip: "Cancel the timer",
        keywords: ["cancel the timer", "cancel the pasta", "stop the timer"],
        steps: [
            .call("timer") { _ in ["action": "cancel", "label": "Pasta"] },
            .sayFrom { memory in memory.last("timer")?["error"] == nil ? "Done, it's cancelled." : "There's no pasta timer running." },
        ]
    )

    /// One of their own shortcuts, run by its name.
    static let shortcut = DemoScenario(
        id: "shortcut",
        request: "Run my Good Night shortcut",
        chip: "Good Night shortcut",
        keywords: ["shortcut"],
        steps: [
            .say("Running it now."),
            .call("run_shortcut") { _ in ["name": "Good Night"] },
            .say("Done. Good Night ran."),
        ]
    )

    /// A photo or a file shared in the app: she looks at it, then asks what they'd like.
    static let shared = DemoScenario(
        id: "shared",
        request: "I'm sharing a photo with you.",
        chip: "Share a photo",
        keywords: ["sharing a photo", "sharing a file"],
        steps: [
            .call("look_at_picture") { _ in [:] },
            .sayFrom { memory in
                guard let name = memory.last("look_at_picture")?["name"]?.string else {
                    return "Got it, I can see it. What would you like to know about it?"
                }
                return "Got it, I have \(name) open. What would you like to know about it?"
            },
        ]
    )

    static let photo = DemoScenario(
        id: "photo",
        request: "What's this plant?",
        chip: "What's this plant?",
        keywords: ["plant", "photo", "what's this", "look at"],
        steps: [
            .say("Show me."),
            .call("ask") { _ in ["kind": "photo", "title": "Show me the plant"] },
            .say("That looks like a monstera. Give it bright, indirect light, and water it when the top inch of soil is dry."),
        ]
    )

    static let agenda = DemoScenario(
        id: "agenda",
        request: "What's on my calendar today?",
        chip: "My day",
        keywords: ["calendar", "agenda", "schedule", "today"],
        steps: [
            .say("One sec."),
            .call("read_calendar") { _ in [:] },
            .say("Three things: stand-up at ten, lunch with Priya at half twelve, and the design review at four."),
        ]
    )

    static let coffee = DemoScenario(
        id: "coffee",
        request: "Get me to the nearest good coffee",
        chip: "Nearest coffee",
        keywords: ["coffee", "cafe", "directions", "get me to"],
        steps: [
            .say("Looking."),
            .call("find_places") { _ in ["query": "coffee"] },
            .call("ask") { memory in
                let places = memory.last("find_places")?["places"]?.array ?? []
                let options = places.prefix(3).map { place -> JSON in
                    .string("\(place["name"]?.string ?? "") | \(place["distance"]?.string ?? ""), \(place["street"]?.string ?? "")")
                }
                return ["kind": "choice", "title": "Which one?", "options": .array(options)]
            },
            .call("ask") { _ in ["kind": "choice", "title": "How are you getting there?", "options": ["Walking", "Driving", "Transit"]] },
            .call("directions") { memory in
                ["destination": memory.last("ask", back: 1)?["chosen"] ?? "coffee", "mode": .string((memory.last("ask")?["chosen"]?.string ?? "walking").lowercased())]
            },
            .sayFrom { memory in "Directions to \(memory.last("ask", back: 1)?["chosen"]?.string ?? "it") are open in Maps." },
        ]
    )

    /// "Tomorrow, 9:00 AM" as she'd say it: "tomorrow at 9:00 AM".
    static func spokenMoment(_ said: String) -> String {
        let parts = said.components(separatedBy: ", ")
        guard parts.count >= 2 else { return said }
        let day = parts.dropLast().joined(separator: ", ")
        let lowered = ["Today", "Tomorrow"].contains(day) ? day.lowercased() : "on \(day)"
        return "\(lowered) at \(parts.last ?? "")"
    }

    /// "1 hr 30 min" as she'd say it: "1 hour 30 minutes".
    static func spokenDuration(_ said: String) -> String {
        let parts = said.split(separator: " ").map(String.init)
        var words: [String] = []
        for index in stride(from: 0, to: parts.count - 1, by: 2) {
            let count = Int(parts[index]) ?? 0
            let unit = ["hr": "hour", "min": "minute", "sec": "second"][parts[index + 1]] ?? parts[index + 1]
            words.append("\(count) \(unit)\(count == 1 ? "" : "s")")
        }
        let text = words.joined(separator: " ")
        return text.prefix(1).uppercased() + text.dropFirst()
    }
}
