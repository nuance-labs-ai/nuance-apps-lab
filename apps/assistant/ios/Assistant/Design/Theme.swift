import SwiftUI

/// The app's motion: every spring is named for what it does.
nonisolated enum Motion {
    /// Mira coming out of the Dynamic Island: about half a second, with a little overshoot, like the island's own.
    static let emerge = Animation.spring(response: 0.9, dampingFraction: 0.78)
    /// Going back in: firmer, no bounce.
    static let retract = Animation.spring(response: 0.55, dampingFraction: 0.95)
    /// A control or a card rising from the bottom.
    static let rise = Animation.spring(response: 0.52, dampingFraction: 0.8)
    /// Things settling after a change.
    static let settle = Animation.spring(response: 0.38, dampingFraction: 0.9)
    /// The stage changing shape between talking and asking.
    static let reshape = Animation.spring(response: 0.5, dampingFraction: 0.84)
}

/// Type: her words in the system serif, the person's in mono, as a transcript
/// sets two voices apart; everything else in the system sans.
nonisolated enum Face {
    static func words(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight, design: .serif) }
    static func ui(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight) }
    static func rounded(_ size: CGFloat, _ weight: Font.Weight = .semibold) -> Font { .system(size: size, weight: weight, design: .rounded) }
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight, design: .monospaced) }
    /// Small capitals over a value, as "CURRENT SESSION" over "Work".
    static func label(_ size: CGFloat = 11) -> Font { .system(size: size, weight: .semibold) }
}

/// The light room and what sits in it. Black belongs to the island: her stage,
/// her result cards and the main button; everything else is paper and ink.
nonisolated enum Palette {
    /// The room: light, a breath cooler at the bottom.
    static let room = Color(red: 0.95, green: 0.95, blue: 0.957)
    static let roomLow = Color(red: 0.9, green: 0.906, blue: 0.922)
    /// Ink on the room and on white cards.
    static let ink = Color(red: 0.07, green: 0.07, blue: 0.08)
    static let inkSecondary = Color(red: 0.07, green: 0.07, blue: 0.08).opacity(0.55)
    static let inkTertiary = Color(red: 0.07, green: 0.07, blue: 0.08).opacity(0.36)
    /// Cards that rise from the bottom, and the fills inside them.
    static let card = Color.white
    static let fill = Color(red: 0.953, green: 0.953, blue: 0.96)
    static let fillStrong = Color(red: 0.91, green: 0.91, blue: 0.925)
    static let line = Color.black.opacity(0.07)
    /// White type on the island, in three strengths, and its own quiet fill.
    static let onIsland = Color.white
    static let onIslandSecondary = Color.white.opacity(0.58)
    static let onIslandTertiary = Color.white.opacity(0.36)
    static let islandFill = Color.white.opacity(0.1)
    /// Her voice, the person's, and stopping.
    static let speaking = Brand.amber
    static let listening = Brand.blueBright
    static let stop = Brand.stop

    /// The colour of what she's doing.
    static func light(_ activity: Conversation.Activity) -> Color {
        switch activity {
        case .speaking, .asking: speaking
        case .thinking: Brand.sage
        case .listening, .connecting: listening
        }
    }
}

extension View {
    /// The soft shadow a card casts on the light room.
    func cardShadow(_ strength: Double = 1) -> some View {
        shadow(color: .black.opacity(0.05 * strength), radius: 1.5, y: 1)
            .shadow(color: .black.opacity(0.09 * strength), radius: 24, y: 14)
    }
}

extension Receipt.Style {
    var tint: Color {
        switch self {
        case .timer: Brand.amber
        case .reminder: Brand.sand
        case .event, .agenda: Brand.blueBright
        case .contacts, .call: Brand.sage
        case .message: Color(red: 0.45, green: 0.82, blue: 0.55)
        case .directions: Brand.blueBright
        case .weather: Brand.amber
        case .shortcut: Color(red: 0.66, green: 0.58, blue: 0.98)
        case .web: Brand.blueBright
        case .email: Color(red: 0.95, green: 0.45, blue: 0.38)
        case .x: Color(white: 0.92)
        }
    }

    /// The small capitals over a receipt's title.
    var label: String {
        switch self {
        case .timer: "TIMER"
        case .reminder: "REMINDER"
        case .event: "ON YOUR CALENDAR"
        case .agenda: "CALENDAR"
        case .contacts: "CONTACT"
        case .message: "MESSAGE"
        case .call: "CALL"
        case .directions: "DIRECTIONS"
        case .weather: "WEATHER"
        case .shortcut: "SHORTCUT"
        case .web: "ON THE WEB"
        case .email: "GMAIL"
        case .x: "ON X"
        }
    }
}
