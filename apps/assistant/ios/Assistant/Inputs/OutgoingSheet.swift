import SwiftUI

/// A reply or a post she drafted, to read, change and send: what it answers,
/// her words in a field, the account it goes from, and Send or Post. Nothing
/// goes out from here: the press is the person's approval, and the tool that
/// asked sends what they approved.
struct OutgoingSheet: View {
    let draft: Outgoing
    let answer: (InputAnswer) -> Void
    @State private var words = ""
    @FocusState private var focused: Bool

    private var count: Int { words.trimmingCharacters(in: .whitespacesAndNewlines).count }
    private var over: Bool { draft.limit.map { count > $0 } ?? false }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let quote = draft.replyingTo {
                VStack(alignment: .leading, spacing: 4) {
                    Text(Typeset.curly(quote.from))
                        .font(Face.ui(13, .semibold))
                        .foregroundStyle(Palette.inkSecondary)
                    Text(Typeset.curly(quote.text))
                        .font(Face.ui(15))
                        .foregroundStyle(Palette.inkSecondary)
                        .lineLimit(3)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 12)
                .padding(.leading, 20)
                .padding(.trailing, 14)
                .background(Palette.fill, in: .rect(cornerRadius: 18, style: .continuous))
                .overlay(alignment: .leading) {
                    Capsule().fill(Palette.inkTertiary).frame(width: 3).padding(.vertical, 12).padding(.leading, 9)
                }
            }
            if let subject = draft.subject {
                HStack(spacing: 6) {
                    Text("Subject").foregroundStyle(Palette.inkTertiary)
                    Text(Typeset.curly(subject)).foregroundStyle(Palette.ink).lineLimit(1)
                }
                .font(Face.ui(14))
            }
            TextField("Write here", text: $words, axis: .vertical)
                .font(Face.ui(18))
                .foregroundStyle(Palette.ink)
                .lineLimit(3...9)
                .focused($focused)
                .padding(16)
                .background(Palette.fill, in: .rect(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(focused ? Palette.ink.opacity(0.25) : .clear))
                .accessibilityIdentifier("outgoing-words")
            HStack {
                Text(draft.service == .x ? "Posts as \(draft.account)" : "Sends from \(draft.account)")
                    .lineLimit(1)
                Spacer(minLength: 8)
                if let limit = draft.limit {
                    Text("\(count)/\(limit)")
                        .monospacedDigit()
                        .foregroundStyle(over ? Brand.danger : Palette.inkTertiary)
                }
            }
            .font(Face.ui(13))
            .foregroundStyle(Palette.inkTertiary)
            HStack(spacing: 10) {
                SecondaryButton(title: "Not now") { answer(.dismissed) }
                PrimaryButton(title: draft.action, symbol: draft.service == .x ? "paperplane.fill" : "arrow.up", enabled: draft.fits(words)) {
                    answer(.publish(words.trimmingCharacters(in: .whitespacesAndNewlines)))
                }
            }
        }
        .onAppear { words = draft.text }
    }
}
