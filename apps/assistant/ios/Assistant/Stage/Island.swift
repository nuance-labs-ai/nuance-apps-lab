import SwiftUI

/// The Dynamic Island's place on this phone, in points from the screen's top left.
nonisolated enum IslandGeometry {
    static let size = CGSize(width: 126, height: 37.33)

    /// Island phones put the status bar's safe area at 59 points or more, with the
    /// island centred and its bottom about 10.67 points above that line: 11 points
    /// from the top on a 59-point phone, 14 on a 62-point one. Anything else gets a
    /// small pill where the status bar is, so she still comes from the top.
    static func rect(screen: CGSize, safeTop: CGFloat) -> CGRect {
        guard safeTop >= 51 else {
            return CGRect(x: (screen.width - 96) / 2, y: max(4, safeTop - 30), width: 96, height: 28)
        }
        let top = max(11, safeTop - 48)
        return CGRect(x: (screen.width - size.width) / 2, y: top, width: size.width, height: size.height)
    }

}

/// The sizes her square takes once she's out.
nonisolated enum StageForm: Equatable {
    /// Large under the island, with everything else beneath her.
    case large
    /// When what's beneath her needs the room: smaller, at the top left, with the call beside her.
    case medium
}

/// Where her square sits in each form, from the screen and the island. Both are
/// squares, as her video is, dropped just below the island, and every frame is
/// whole on screen: no edge runs off it and nothing cuts across one.
nonisolated struct StageLayout: Equatable {
    let screen: CGSize
    let island: CGRect

    /// Between the island and the square below it.
    static let drop: CGFloat = 14
    static let squareRadius: CGFloat = 44
    static let mediumRadius: CGFloat = 30
    /// Between the medium square and the call beside it.
    static let gutter: CGFloat = 16

    init(screen: CGSize, safeTop: CGFloat) {
        self.screen = screen
        self.island = IslandGeometry.rect(screen: screen, safeTop: safeTop)
    }

    /// The large square's side: the text column's width, and never more than about
    /// two fifths of the screen's height, so her words have room below it.
    var squareSide: CGFloat {
        min(screen.width - 2 * Spacing.margin, (screen.height * 0.42).rounded())
    }

    /// The medium square's side: a little over half the column, leaving the call room beside it.
    var mediumSide: CGFloat {
        ((screen.width - 2 * Spacing.margin - Self.gutter) * 0.55).rounded()
    }

    func rect(_ form: StageForm) -> CGRect {
        switch form {
        case .large:
            let side = squareSide
            return CGRect(x: (screen.width - side) / 2, y: island.maxY + Self.drop, width: side, height: side)
        case .medium:
            let side = mediumSide
            return CGRect(x: Spacing.margin, y: island.maxY + Self.drop, width: side, height: side)
        }
    }

    func radius(_ form: StageForm) -> CGFloat {
        form == .large ? Self.squareRadius : Self.mediumRadius
    }

    /// The call beside the medium square, as tall as it, out to the text column's edge.
    var beside: CGRect {
        let square = rect(.medium)
        let x = square.maxX + Self.gutter
        return CGRect(x: x, y: square.minY, width: screen.width - Spacing.margin - x, height: square.height)
    }

    /// Where what's beneath her starts in `form`.
    func contentTop(_ form: StageForm) -> CGFloat {
        rect(form).maxY + (form == .large ? 24 : 20)
    }

    /// Room to spare before the medium form gives way to the large one again.
    static let spare: CGFloat = 32

    /// The form for what's beneath her, with `need` and `room` measured in `current`:
    /// large while it fits under the large square, medium when it doesn't. The medium
    /// form leaves out `extra` that the large one adds beneath her. It gives way to the
    /// large form only with room to spare, so a line more or less doesn't swing her back
    /// and forth, and never while `holding` between one control and the next.
    func form(after current: StageForm, need: CGFloat, room: CGFloat, extra: CGFloat, holding: Bool) -> StageForm {
        let roomLarge = room - (contentTop(.large) - contentTop(current))
        let needLarge = need + (current == .medium ? extra : 0)
        switch current {
        case .large: return needLarge > roomLarge + 1 ? .medium : .large
        case .medium: return needLarge < roomLarge - Self.spare && !holding ? .large : .medium
        }
    }
}

/// The island growing into the stage. `progress` runs from 0, the island
/// itself, to 1, the stage; a spring takes it a little past 1 and back, which
/// overshoots the stage the way the system's island does. Its width leads and
/// its height and drop follow, so it widens first and then falls into place.
/// The content is laid out at its final size and revealed through the shape.
nonisolated struct IslandMorph: ViewModifier, Animatable {
    var progress: CGFloat
    var target: CGRect
    var topRadius: CGFloat
    var bottomRadius: CGFloat
    let island: CGRect

    var animatableData: AnimatablePair<CGFloat, AnimatablePair<CGRect.AnimatableData, AnimatablePair<CGFloat, CGFloat>>> {
        get { AnimatablePair(progress, AnimatablePair(target.animatableData, AnimatablePair(topRadius, bottomRadius))) }
        set {
            progress = newValue.first
            target.animatableData = newValue.second.first
            topRadius = newValue.second.second.first
            bottomRadius = newValue.second.second.second
        }
    }

    func body(content: Content) -> some View {
        let outline = Self.outline(progress: progress, island: island, target: target, top: topRadius, bottom: bottomRadius)
        // Her picture shows through the shape as it grows, as if a window opened in the island.
        let reveal = Self.smoothstep(0.1, 0.6, progress)
        // The shape lifts off the room as it grows: its shadow grows with it.
        let lift = Double(Self.smoothstep(0, 1, progress))
        ZStack(alignment: .topLeading) {
            outline
                .fill(Color.black)
                .shadow(color: .black.opacity(0.08 * lift), radius: 2, y: 1)
                .shadow(color: .black.opacity(0.24 * lift), radius: 34 * lift, y: 20 * lift)
            content
                .frame(width: target.width, height: target.height, alignment: .topLeading)
                .scaleEffect(0.94 + 0.06 * Self.smoothstep(0.1, 1, progress), anchor: .top)
                .opacity(reveal)
                .position(x: target.midX, y: target.midY)
                .mask { outline }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(progress > 0.6)
    }

    /// The shape at `progress`: per-axis easing between the island and the stage.
    static func outline(progress p: CGFloat, island: CGRect, target: CGRect, top: CGFloat, bottom: CGFloat) -> MorphOutline {
        let across = signedPower(p, 0.72)
        let down = signedPower(p, 1.4)
        let rect = CGRect(
            x: lerp(island.minX, target.minX, across),
            y: lerp(island.minY, target.minY, down),
            width: max(1, lerp(island.width, target.width, across)),
            height: max(1, lerp(island.height, target.height, down))
        )
        let capsule = island.height / 2
        let limit = min(rect.width, rect.height) / 2
        return MorphOutline(
            rect: rect,
            top: min(limit, lerp(capsule, top, p)),
            bottom: min(limit, lerp(capsule, bottom, p))
        )
    }

    static func lerp(_ a: CGFloat, _ b: CGFloat, _ t: CGFloat) -> CGFloat { a + (b - a) * t }

    /// A power that keeps its sign, so a spring's undershoot below 0 stays sane.
    static func signedPower(_ value: CGFloat, _ exponent: CGFloat) -> CGFloat {
        value < 0 ? -pow(-value, exponent) : pow(value, exponent)
    }

    static func smoothstep(_ edge0: CGFloat, _ edge1: CGFloat, _ x: CGFloat) -> CGFloat {
        let t = min(1, max(0, (x - edge0) / (edge1 - edge0)))
        return t * t * (3 - 2 * t)
    }
}

/// A rounded rectangle drawn at `rect` within the full-screen space it is given.
nonisolated struct MorphOutline: Shape {
    var rect: CGRect
    var top: CGFloat
    var bottom: CGFloat

    func path(in _: CGRect) -> Path {
        UnevenRoundedRectangle(
            topLeadingRadius: top,
            bottomLeadingRadius: bottom,
            bottomTrailingRadius: bottom,
            topTrailingRadius: top,
            style: .continuous
        )
        .path(in: rect)
    }
}
