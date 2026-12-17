import SwiftUI

/// What her tools did, newest on top, each rising into place as it lands.
struct ReceiptStack: View {
    let conversation: Conversation

    var body: some View {
        VStack(spacing: 10) {
            ForEach(conversation.receipts.suffix(2).reversed()) { receipt in
                ReceiptCard(receipt: receipt, conversation: conversation)
                    .transition(.asymmetric(
                        insertion: .move(edge: .bottom).combined(with: .opacity).combined(with: .scale(scale: 0.94)),
                        removal: .opacity
                    ))
            }
        }
        .animation(Motion.rise, value: conversation.receipts.map(\.id))
    }
}

/// One receipt as a small black island: small capitals over what happened,
/// a large figure where there is one (a countdown, a temperature), a day's
/// events as rows, the way the system's own island sets them, a picture
/// above it all when there is one (a page she opened), and under a timer the
/// buttons that pause, resume or cancel it.
struct ReceiptCard: View {
    let receipt: Receipt
    /// Where a timer's buttons go; none, no buttons.
    var conversation: Conversation?
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let picture = receipt.picture {
                Color.clear
                    .frame(height: 168)
                    .overlay(alignment: .top) {
                        Image(uiImage: picture)
                            .resizable()
                            .scaledToFill()
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .accessibilityLabel("The page she opened")
            }
            HStack(alignment: .center, spacing: 14) {
                if receipt.style == .weather {
                    Image(systemName: receipt.glyph)
                        .font(.system(size: 34))
                        .symbolRenderingMode(.multicolor)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(receipt.style.label)
                        .font(Face.label(10))
                        .tracking(0.9)
                        .foregroundStyle(Palette.onIslandTertiary)
                    Text(Typeset.curly(receipt.title))
                        .font(Face.ui(18, .semibold))
                        .foregroundStyle(Palette.onIsland)
                        .lineLimit(1)
                    Text(Typeset.curly(receipt.detail))
                        .font(Face.ui(13))
                        .lineSpacing(2)
                        .foregroundStyle(Palette.onIslandSecondary)
                        // A look-up's answer or a post is a few lines; other details a line or two.
                        .lineLimit([.web, .x].contains(receipt.style) ? 4 : 2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                figure
            }
            if !receipt.rows.isEmpty {
                VStack(alignment: .leading, spacing: 9) {
                    ForEach(receipt.rows) { row in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text(row.leading)
                                .font(Face.mono(12, .medium))
                                .foregroundStyle(receipt.style.tint)
                                .frame(width: 74, alignment: .leading)
                            Text(row.text)
                                .font(Face.ui(15, .medium))
                                .foregroundStyle(Palette.onIsland)
                                .lineLimit(1)
                        }
                    }
                }
                .padding(.top, 2)
            }
            if receipt.style == .timer, receipt.timer != nil, let conversation {
                HStack(spacing: 10) {
                    let running = receipt.ends != nil
                    TimerButton(title: running ? "Pause" : "Resume", symbol: running ? "pause.fill" : "play.fill") {
                        conversation.control(receipt, running ? .pause : .resume)
                    }
                    TimerButton(title: "Cancel", symbol: "xmark") { conversation.control(receipt, .cancel) }
                }
            }
        }
        .padding(.horizontal, Spacing.inset)
        .padding(.vertical, 18)
        .background(Color.black, in: .rect(cornerRadius: 30, style: .continuous))
        .cardShadow(1.1)
        .contentShape(.rect(cornerRadius: 30))
        .onTapGesture {
            if let link = receipt.link { openURL(link) }
        }
        .accessibilityElement(children: .combine)
    }

    /// The large figure on the right: a live countdown, a temperature, or the style's mark.
    @ViewBuilder private var figure: some View {
        let now = Date.now
        if let ends = receipt.ends, ends > now {
            Text(timerInterval: now...ends, countsDown: true)
                .font(Face.ui(34, .medium))
                .monospacedDigit()
                .foregroundStyle(receipt.style.tint)
                .multilineTextAlignment(.trailing)
                .frame(width: 110, alignment: .trailing)
        } else if let figure = receipt.figure {
            Text(figure)
                .font(Face.ui(40, .medium))
                .foregroundStyle(Palette.onIsland)
        } else {
            Image(systemName: receipt.glyph)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(receipt.style.tint)
                .frame(width: 40, height: 40)
                .background(Palette.islandFill, in: .circle)
        }
    }
}

/// A timer card's small button: pause, resume or cancel.
private struct TimerButton: View {
    let title: String
    let symbol: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(Face.ui(14, .semibold))
                .foregroundStyle(Palette.onIsland)
                .padding(.horizontal, 14)
                .frame(height: 34)
                .background(Palette.islandFill, in: .capsule)
        }
        .buttonStyle(Pressable())
    }
}
