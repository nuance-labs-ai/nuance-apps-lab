import SwiftUI

/// The app's spacing, on an eight-point rhythm.
nonisolated enum Spacing {
    /// Text and cards on the room keep this far from the screen's edges.
    static let margin: CGFloat = 24
    /// Floating controls, the tray and the call bar, sit this close to the edges.
    static let float: CGFloat = 10
    /// Inside a card.
    static let inset: CGFloat = 20
}

/// Display typography for words that arrive as plain text.
nonisolated enum Typeset {
    /// Straight quotes and apostrophes as typographic ones: it's → it’s, "hi" → “hi”.
    /// For showing words only; what the person typed is sent as they typed it.
    static func curly(_ text: String) -> String {
        var out = ""
        out.reserveCapacity(text.count)
        var previous: Character = " "
        for character in text {
            switch character {
            case "'":
                out.append(previous.isLetter || previous.isNumber || previous == "." ? "\u{2019}" : "\u{2018}")
            case "\"":
                out.append(previous.isWhitespace || previous == "(" || previous == "[" || out.isEmpty ? "\u{201C}" : "\u{201D}")
            default:
                out.append(character)
            }
            previous = character
        }
        return out
    }
}

/// Lays its children out in rows, wrapping to the next row at the edge, as
/// chips do: every pick visible inside the card's margins, none cut off.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let rows = Self.rows(subviews, width: width, spacing: spacing)
        let height = rows.map(\.height).reduce(0, +) + lineSpacing * CGFloat(max(0, rows.count - 1))
        let used = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? used, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in Self.rows(subviews, width: bounds.width, spacing: spacing) {
            var x = bounds.minX
            for index in row.indices {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + lineSpacing
        }
    }

    private struct Row {
        var indices: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private static func rows(_ subviews: Subviews, width: CGFloat, spacing: CGFloat) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(.unspecified)
            let needed = row.indices.isEmpty ? size.width : row.width + spacing + size.width
            if needed > width, !row.indices.isEmpty {
                rows.append(row)
                row = Row()
            }
            row.width = row.indices.isEmpty ? size.width : row.width + spacing + size.width
            row.height = max(row.height, size.height)
            row.indices.append(index)
        }
        if !row.indices.isEmpty { rows.append(row) }
        return rows
    }
}
