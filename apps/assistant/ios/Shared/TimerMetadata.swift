import AlarmKit
import SwiftUI

/// What a timer Mira set carries into its countdown Live Activity.
nonisolated struct TimerMetadata: AlarmMetadata {
    var label: String
}

/// The brand's colours, shared by the app and its widgets
/// (nuance/docs/brand/README.md, section 4.1, the handoff palette).
nonisolated enum Brand {
    static let ink = Color(red: 0x1D / 255, green: 0x31 / 255, blue: 0x40 / 255)
    static let blue = Color(red: 0x70 / 255, green: 0x87 / 255, blue: 0xB7 / 255)
    static let blueBright = Color(red: 0x75 / 255, green: 0x95 / 255, blue: 0xD5 / 255)
    static let sage = Color(red: 0x96 / 255, green: 0xB1 / 255, blue: 0xAD / 255)
    static let sand = Color(red: 0xD1 / 255, green: 0xC8 / 255, blue: 0x98 / 255)
    static let clay = Color(red: 0xA9 / 255, green: 0x82 / 255, blue: 0x4C / 255)
    static let amber = Color(red: 0xE3 / 255, green: 0xA5 / 255, blue: 0x4E / 255)
    static let danger = Color(red: 0xB4 / 255, green: 0x55 / 255, blue: 0x3D / 255)

    /// The wave's gradient, cool to warm: her light.
    static let wave: [Color] = [blueBright, sage, sand, amber]

    /// End, in the call bar and in the island: a call's red, not the handoff palette's.
    static let stop = Color(red: 0.92, green: 0.26, blue: 0.21)
    /// A call under way, in the compact island: the system's call green.
    static let call = Color(red: 0.19, green: 0.82, blue: 0.35)
}
