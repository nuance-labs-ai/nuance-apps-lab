import SwiftUI

/// Mira out of the Dynamic Island: the island's black grown into her square,
/// large under it while what's beneath her fits, and smaller at the top left,
/// with the call beside her, when it doesn't.
struct StageView: View {
    let conversation: Conversation
    let layout: StageLayout
    let form: StageForm
    let emergence: CGFloat

    var body: some View {
        let stage = layout.rect(form)
        let radius = layout.radius(form)
        ZStack(alignment: .topLeading) {
            VoiceGlow(conversation: conversation, stage: stage, emergence: emergence)
            StageContent(conversation: conversation, form: form, size: stage.size)
                .modifier(IslandMorph(
                    progress: emergence,
                    target: stage,
                    topRadius: radius,
                    bottomRadius: radius,
                    island: layout.island
                ))
        }
        .animation(Motion.reshape, value: form)
    }
}

/// Her picture filling her square, laid out at its final size.
struct StageContent: View {
    @Environment(AppModel.self) private var app
    let conversation: Conversation
    let form: StageForm
    let size: CGSize

    var body: some View {
        ZStack {
            Color.black
            PersonaPicture(conversation: conversation)
                .frame(width: size.width, height: size.height)
                .background {
                    // Where her live window comes from when the person leaves her screen.
                    if let pip = app.pip { PiPAnchor(pip: pip) }
                }
                .overlay(alignment: .bottom) {
                    VStack(spacing: 6) {
                        // Beside the medium square, the call says where she is.
                        if form == .large, case .connecting(let status) = conversation.stage {
                            Arriving(status: status)
                                .transition(.opacity)
                        }
                        if !conversation.stage.isOver {
                            Grabber { Task { await app.collapse() } }
                        }
                    }
                }
        }
        .frame(width: size.width, height: size.height)
    }
}

/// A voice as four bars while she or the person speaks; a soft sweep while she works.
struct Signal: View {
    let conversation: Conversation
    var tint: Color?

    var body: some View {
        let activity = conversation.activity
        TimelineView(.animation(minimumInterval: 1 / 30)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            HStack(spacing: 3.5) {
                ForEach(0..<4, id: \.self) { index in
                    Capsule()
                        .fill(tint ?? Palette.light(activity))
                        .frame(width: 4, height: height(index, t: t, activity: activity))
                }
            }
            .frame(maxHeight: .infinity)
        }
        .accessibilityLabel(PersonaActivityAttributes.ContentState.Mode(rawValue: activity.rawValue)?.words ?? "")
    }

    private func height(_ index: Int, t: Double, activity: Conversation.Activity) -> CGFloat {
        let phase = Double(index) * 0.9
        switch activity {
        case .speaking:
            let level = min(1, conversation.personaLevel * 2.2)
            return 4 + 14 * CGFloat(level) * CGFloat(0.55 + 0.45 * abs(sin(t * 7.5 + phase)))
        case .listening:
            let level = conversation.micMuted ? 0 : min(1, conversation.userLevel * 2.5)
            return 4 + 3 * CGFloat(0.5 + 0.5 * sin(t * 2.2 + phase)) + 11 * CGFloat(level)
        case .thinking:
            return 4 + 9 * CGFloat(max(0, sin(t * 4 - phase)))
        case .asking:
            return 5 + 2 * CGFloat(sin(t * 1.6 + phase))
        case .connecting:
            return 4 + 4 * CGFloat(max(0, sin(t * 3 - phase)))
        }
    }
}

/// What she's doing, in a few words: what she made when it's on screen, reading
/// what she was given, or her state.
enum Doing {
    static func words(for conversation: Conversation) -> String {
        if conversation.input?.kind == .recipe { return conversation.shared?.kind == .screenshot ? "From your screenshot" : "Made for you" }
        if let reading = conversation.reading, conversation.input == nil {
            switch reading.kind {
            case .screenshot: return "Reading your screenshot"
            case .photo: return "Looking at your photo"
            case .file: return "Reading your file"
            }
        }
        return PersonaActivityAttributes.ContentState.Mode(rawValue: conversation.activity.rawValue)?.words ?? ""
    }
}

/// The call beside her medium square: who she is and what she's doing, how long
/// the call has run, and what she's done in it, newest first.
struct CallPanel: View {
    let conversation: Conversation

    var body: some View {
        let doing = Doing.words(for: conversation)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text("Mira")
                    .font(Face.ui(19, .bold))
                    .foregroundStyle(Palette.ink)
                if conversation.mode == .demo { DemoMark() }
            }
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Circle()
                    .fill(Palette.light(conversation.activity))
                    .frame(width: 8, height: 8)
                    .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                Text(doing)
                    .font(Face.ui(14, .semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .contentTransition(.opacity)
            }
            .padding(.top, 8)
            CallClock(conversation: conversation, lead: "On call · ")
                .font(Face.ui(14))
                .foregroundStyle(Palette.inkSecondary)
                .padding(.top, 4)
            Rectangle()
                .fill(Palette.line)
                .frame(height: 1)
                .padding(.vertical, 12)
            Text("THIS CALL")
                .font(Face.label(11))
                .tracking(0.9)
                .foregroundStyle(Palette.inkTertiary)
            VStack(alignment: .leading, spacing: 7) {
                if conversation.receipts.isEmpty {
                    Text("Nothing yet")
                        .font(Face.ui(14))
                        .foregroundStyle(Palette.inkTertiary)
                } else {
                    ForEach(conversation.receipts.reversed()) { receipt in
                        Done(receipt: receipt)
                    }
                }
            }
            .padding(.top, 7)
            Spacer(minLength: 0)
        }
        .padding(.top, 2)
        .animation(.easeOut(duration: 0.2), value: doing)
        .animation(Motion.settle, value: conversation.receipts.map(\.id))
    }

    /// One thing she did in this call, as a line: a running timer counts down on it.
    private struct Done: View {
        let receipt: Receipt

        var body: some View {
            HStack(spacing: 7) {
                Image(systemName: receipt.glyph)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(Palette.inkSecondary)
                    .frame(width: 16)
                Text(Typeset.curly(receipt.title))
                    .font(Face.ui(14, .medium))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if let ends = receipt.ends, ends > .now {
                    Text(timerInterval: Date.now...ends, countsDown: true)
                        .font(Face.ui(14, .semibold))
                        .monospacedDigit()
                        .foregroundStyle(receipt.style.tint)
                        .frame(width: 48, alignment: .trailing)
                }
            }
            .transition(.opacity.combined(with: .offset(y: -6)))
        }
    }
}

/// What she's doing and how long the call has run: beneath her large square
/// while the call bar, which says the same, is away.
struct StatusLine: View {
    /// Its height and the gap under it, which the large form adds beneath her.
    static let space: CGFloat = height + 18
    static let height: CGFloat = 20
    let conversation: Conversation

    var body: some View {
        HStack(spacing: 7) {
            Circle()
                .fill(Palette.light(conversation.activity))
                .frame(width: 8, height: 8)
            Text(Doing.words(for: conversation))
                .font(Face.ui(15, .semibold))
                .foregroundStyle(Palette.ink)
                .contentTransition(.opacity)
            CallClock(conversation: conversation, lead: "· ")
                .font(Face.ui(15, .medium))
                .foregroundStyle(Palette.inkTertiary)
        }
        .lineLimit(1)
        .frame(height: Self.height)
        .animation(.easeOut(duration: 0.2), value: Doing.words(for: conversation))
    }
}

/// How long the call has run, counting up, after `lead`; nothing until she's live.
struct CallClock: View {
    let conversation: Conversation
    let lead: String

    var body: some View {
        if let started = conversation.startedAt {
            HStack(spacing: 0) {
                Text(lead)
                Text(timerInterval: started...Date.distantFuture, countsDown: false)
                    .monospacedDigit()
            }
        }
    }
}

/// "DEMO", on a small grey capsule: nothing leaves the phone.
struct DemoMark: View {
    var body: some View {
        Text("DEMO")
            .font(Face.label(10))
            .tracking(0.9)
            .foregroundStyle(Palette.inkSecondary)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(Palette.fillStrong, in: .capsule)
            .accessibilityLabel("Demo: nothing leaves the phone")
    }
}

/// Three dots and a few words while she arrives.
struct Arriving: View {
    let status: String

    var body: some View {
        HStack(spacing: 10) {
            Dots()
            Text(status)
                .font(Face.ui(14, .medium))
                .foregroundStyle(.white.opacity(0.92))
                .contentTransition(.opacity)
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 16)
        .background(.black.opacity(0.45), in: .capsule)
        .animation(.easeInOut(duration: 0.3), value: status)
    }
}

/// The grabber at the foot of her square, as an expanded notification has one:
/// tap it, or push her up, and she folds back into the Dynamic Island.
struct Grabber: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Capsule()
                .fill(.white.opacity(0.62))
                .frame(width: 40, height: 5)
                .shadow(color: .black.opacity(0.35), radius: 4, y: 1)
                .frame(width: 120, height: 30)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Put Mira back in the Dynamic Island")
    }
}

/// Three dots that pulse in turn while something is on its way.
struct Dots: View {
    var color: Color = .white

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            HStack(spacing: 5) {
                ForEach(0..<3, id: \.self) { index in
                    Circle()
                        .fill(color)
                        .frame(width: 5, height: 5)
                        .opacity(0.3 + 0.7 * max(0, sin(t * 4 - Double(index) * 0.7)))
                }
            }
        }
        .accessibilityHidden(true)
    }
}
