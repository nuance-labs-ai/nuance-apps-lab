import Foundation
import UIKit

/// Her tools, by the names `agent/tools.json` mints them with.
nonisolated enum ToolName: String, CaseIterable, Sendable {
    case ask
    case timer
    case addReminder = "add_reminder"
    case addEvent = "add_event"
    case readCalendar = "read_calendar"
    case findContacts = "find_contacts"
    case sendMessage = "send_message"
    case call
    case findPlaces = "find_places"
    case directions
    case weather
    case lookAtPicture = "look_at_picture"
    case showRecipe = "show_recipe"
    case runShortcut = "run_shortcut"
    case browseWeb = "browse_web"
    case inbox
}

/// What a tool may do to the conversation on the phone: put a control in front
/// of the person and wait for their answer, show what it did, and hand a
/// message to Messages for them to send.
protocol ToolSurface: AnyObject {
    /// What the person last gave her to look at; nil when there's nothing.
    var shared: Shared? { get }
    /// `look_at_picture` has handed over what they gave her.
    func sharedSeen()
    func ask(_ request: InputRequest) async -> InputAnswer
    func show(_ receipt: Receipt)
    /// The cards on screen, oldest first.
    var receipts: [Receipt] { get }
    /// Puts `receipt` in place of the card with its id, while that card is shown.
    func update(_ receipt: Receipt)
    /// Takes the card with this id off the screen.
    func withdraw(_ id: Receipt.ID)
    func compose(_ draft: MessageDraft) async -> MessageOutcome
}

/// Runs her tool calls. The live app does them on the phone; the demo
/// pretends, with the same controls and receipts.
protocol Toolbox: AnyObject {
    func run(_ call: ToolCall, on surface: ToolSurface) async -> ToolOutput
}

/// `ask`, the same live and in the demo: the control is real either way.
enum AskTool {
    static func run(_ call: ToolCall, on surface: ToolSurface) async -> ToolOutput {
        switch InputRequest.read(call.arguments ?? [:], id: call.callId) {
        case .failure(let failure):
            return failure.output
        case .success(let request):
            return await surface.ask(request).output(for: request)
        }
    }
}

/// Something a tool did or found, shown under her as a card.
nonisolated struct Receipt: Identifiable, Equatable, Sendable {
    nonisolated enum Style: String, Sendable {
        case timer, reminder, event, agenda, contacts, message, call, directions, weather, shortcut, web, email, x
    }

    nonisolated struct Row: Identifiable, Equatable, Sendable {
        let id: Int
        let leading: String
        let text: String
    }

    let id = UUID()
    let style: Style
    /// An SF Symbol; the style's own when nil.
    var symbol: String?
    let title: String
    var detail: String
    /// A figure set large beside the title, such as a temperature.
    var figure: String?
    /// A timer's end, for its live countdown.
    var ends: Date?
    var rows: [Row] = []
    /// Where tapping the card goes, such as the event in Calendar.
    var link: URL?
    /// The timer this card counts down, by its AlarmKit id: changed from the card, and gone when it's done.
    var timer: UUID?
    /// A picture on the card, such as the page she opened.
    var picture: UIImage?

    var glyph: String {
        if let symbol { return symbol }
        return switch style {
        case .timer: "timer"
        case .reminder: "checklist"
        case .event: "calendar.badge.plus"
        case .agenda: "calendar"
        case .contacts: "person.crop.circle"
        case .message: "message.fill"
        case .call: "phone.fill"
        case .directions: "arrow.triangle.turn.up.right.diamond.fill"
        case .weather: "cloud.sun.fill"
        case .shortcut: "square.2.layers.3d.fill"
        case .web: "safari"
        case .email: "envelope.fill"
        case .x: "at"
        }
    }

    /// Equal when the card draws the same, so SwiftUI redraws one that changed in
    /// place (a timer paused); a picture is compared by identity, not by its pixels.
    static func == (a: Receipt, b: Receipt) -> Bool {
        a.id == b.id && a.style == b.style && a.symbol == b.symbol && a.title == b.title && a.detail == b.detail
            && a.figure == b.figure && a.ends == b.ends && a.rows == b.rows && a.link == b.link && a.timer == b.timer
            && a.picture === b.picture
    }
}

/// A text for Messages, ready for the person to send.
nonisolated struct MessageDraft: Identifiable, Equatable, Sendable {
    let id = UUID()
    let to: String
    let name: String?
    let body: String
}

nonisolated enum MessageOutcome: String, Sendable {
    case sent, cancelled, failed
    /// This phone can't send texts from an app, as the Simulator.
    case unavailable
}
