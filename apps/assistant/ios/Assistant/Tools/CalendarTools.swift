import EventKit
import Foundation

/// `add_reminder`, `add_event` and `read_calendar`, on the person's own
/// Reminders and calendars. Access is asked for the first time each is needed.
final class CalendarTools {
    private let store = EKEventStore()

    func addReminder(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let title = arguments.text("title") else { return .failure("add_reminder needs a title.") }
        var due: Date?
        if let text = arguments.text("due") {
            guard let date = ISODates.parse(text) else { return .failure("due isn't an ISO 8601 date-time: \(text).") }
            due = date
        }
        do {
            guard try await store.requestFullAccessToReminders() else { return .failure(Self.denied("Reminders")) }
            guard let list = store.defaultCalendarForNewReminders() else { return .failure("The person has no Reminders list to add to.") }
            let reminder = EKReminder(eventStore: store)
            reminder.title = InputRequest.clip(title, 120)
            reminder.notes = arguments.text("notes").map { InputRequest.clip($0, 300) }
            reminder.calendar = list
            if let due {
                reminder.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .timeZone], from: due)
                reminder.addAlarm(EKAlarm(absoluteDate: due))
            }
            try store.save(reminder, commit: true)
            surface.show(Receipt(style: .reminder, title: reminder.title, detail: due.map { Spoken.moment($0) } ?? list.title, link: URL(string: "x-apple-reminderkit://")))
            var answer: [String: JSON] = ["added": true, "title": .string(reminder.title), "list": .string(list.title)]
            if let due { answer["due"] = .string(ISODates.string(due)) }
            return .json(.object(answer))
        } catch {
            return .failure("The reminder couldn't be added: \(error.localizedDescription)")
        }
    }

    /// `add_to_list`: items into one of their Reminders lists by name, made when there's none.
    func addToList(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let name = arguments.text("list") else { return .failure("add_to_list needs a list: its name, like Groceries.") }
        let items = (arguments["items"]?.array ?? []).compactMap(\.string)
            .map { InputRequest.clip($0.trimmingCharacters(in: .whitespacesAndNewlines), 120) }
            .filter { !$0.isEmpty }
            .prefix(30)
        guard !items.isEmpty else { return .failure("add_to_list needs items: one line each.") }
        do {
            guard try await store.requestFullAccessToReminders() else { return .failure(Self.denied("Reminders")) }
            let list = try self.list(named: name)
            for item in items {
                let reminder = EKReminder(eventStore: store)
                reminder.title = item
                reminder.calendar = list
                try store.save(reminder, commit: false)
            }
            try store.commit()
            surface.show(Receipt(style: .reminder, title: list.title, detail: "\(items.count) item\(items.count == 1 ? "" : "s") added",
                                 link: URL(string: "x-apple-reminderkit://")))
            return .json(["added": .number(Double(items.count)), "list": .string(list.title)])
        } catch {
            return .failure("The list couldn't be updated: \(error.localizedDescription)")
        }
    }

    /// Their Reminders list called `name`, in any case; a new one in their default account when there's none.
    private func list(named name: String) throws -> EKCalendar {
        let wanted = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let found = store.calendars(for: .reminder).first(where: {
            $0.title.compare(wanted, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame
        }) { return found }
        guard let source = store.defaultCalendarForNewReminders()?.source else { throw NoListAccount() }
        let list = EKCalendar(for: .reminder, eventStore: store)
        list.title = InputRequest.clip(wanted, 40)
        list.source = source
        try store.saveCalendar(list, commit: true)
        return list
    }

    private struct NoListAccount: LocalizedError {
        var errorDescription: String? { "There's no Reminders account to make the list in." }
    }

    func addEvent(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let title = arguments.text("title") else { return .failure("add_event needs a title.") }
        guard let startText = arguments.text("start"), let start = ISODates.parse(startText) else {
            return .failure("add_event needs start, an ISO 8601 date-time with its offset.")
        }
        let end = arguments.text("end").flatMap(ISODates.parse) ?? start.addingTimeInterval(3_600)
        guard end > start else { return .failure("end must come after start.") }
        do {
            guard try await store.requestWriteOnlyAccessToEvents() else { return .failure(Self.denied("Calendars")) }
            let event = EKEvent(eventStore: store)
            event.title = InputRequest.clip(title, 120)
            event.startDate = start
            event.endDate = end
            event.location = arguments.text("location")
            event.notes = arguments.text("notes").map { InputRequest.clip($0, 300) }
            event.calendar = store.defaultCalendarForNewEvents
            try store.save(event, span: .thisEvent, commit: true)
            let place = event.location.map { " · \($0)" } ?? ""
            surface.show(Receipt(style: .event, title: event.title, detail: Spoken.moment(start) + place, link: Self.calendarLink(start)))
            return .json(["added": true, "title": .string(event.title), "start": .string(ISODates.string(start)), "end": .string(ISODates.string(end))])
        } catch {
            return .failure("The event couldn't be added: \(error.localizedDescription)")
        }
    }

    func read(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        let calendar = Calendar.current
        let from = calendar.startOfDay(for: arguments.text("from").flatMap(ISODates.parse) ?? .now)
        let days = min(7, max(1, arguments["days"]?.int ?? 1))
        guard let until = calendar.date(byAdding: .day, value: days, to: from) else { return .failure("Those days can't be read.") }
        do {
            guard try await store.requestFullAccessToEvents() else { return .failure(Self.denied("Calendars")) }
            let events = store.events(matching: store.predicateForEvents(withStart: from, end: until, calendars: nil))
                .sorted { $0.startDate < $1.startDate }
                .prefix(20)
            let rows = events.enumerated().map { index, event in
                Receipt.Row(id: index, leading: event.isAllDay ? "All day" : Spoken.time(event.startDate), text: event.title ?? "Busy")
            }
            let span = days == 1 ? Spoken.day(from) : "Next \(days) days"
            surface.show(Receipt(style: .agenda, title: span, detail: events.isEmpty ? "Nothing on" : "\(events.count) event\(events.count == 1 ? "" : "s")",
                                 rows: Array(rows.prefix(5)), link: Self.calendarLink(from)))
            return .json(["from": .string(ISODates.day(from)), "days": .number(Double(days)), "events": .array(events.map { event in
                var item: [String: JSON] = [
                    "title": .string(event.title ?? "Busy"),
                    "start": .string(ISODates.string(event.startDate)),
                    "end": .string(ISODates.string(event.endDate)),
                    "all_day": .bool(event.isAllDay),
                ]
                if let location = event.location, !location.isEmpty { item["location"] = .string(location) }
                return .object(item)
            })])
        } catch {
            return .failure("The calendar couldn't be read: \(error.localizedDescription)")
        }
    }

    private static func denied(_ what: String) -> String {
        "The person hasn't given Mira access to \(what). They can allow it in Settings, under Mira."
    }

    /// Calendar at that day.
    private static func calendarLink(_ date: Date) -> URL? {
        URL(string: "calshow:\(Int(date.timeIntervalSinceReferenceDate))")
    }
}
