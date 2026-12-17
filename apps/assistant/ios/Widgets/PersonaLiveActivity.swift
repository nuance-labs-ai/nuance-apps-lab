import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// Mira in the Dynamic Island as a call. Compact, how long you've been talking,
/// in a call's green, and a camera. Opened, which a press does at once, her face
/// beside the time and her name, with End, and quick actions below: mute, two
/// everyday questions, and her app. While she asks something, the question and
/// the answers the island can take take their place. The Lock Screen shows the
/// same. iOS draws the island from still pictures, so her face here is her
/// latest frame from the app, a new one every second or two, each fading into
/// the next; tapping her opens the app, where she's live.
struct PersonaLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PersonaActivityAttributes.self) { context in
            LockScreenCall(state: context.state, since: context.attributes.startedAt)
                .activityBackgroundTint(Color.black.opacity(0.82))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(PersonaLinks.open)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Portrait(size: state.question == nil ? 64 : 52, file: state.portrait)
                        .padding(.leading, 6)
                        .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    CallTitle(state: state, since: context.attributes.startedAt)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    EndButton()
                        .padding(.trailing, 6)
                        .padding(.top, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Group {
                        if let question = state.question {
                            Answers(question: question)
                        } else {
                            QuickActions(muted: state.muted)
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.top, 6)
                }
            } compactLeading: {
                if let connectedAt = state.connectedAt {
                    CallTimer(since: connectedAt)
                        .padding(.leading, 4)
                } else {
                    Face(size: 22, file: state.portrait)
                }
            } compactTrailing: {
                if state.connectedAt != nil {
                    CallGlyph()
                } else {
                    Calling(since: context.attributes.startedAt, size: 18)
                }
            } minimal: {
                if state.connectedAt != nil {
                    CallGlyph()
                } else {
                    Calling(since: context.attributes.startedAt, size: 18)
                }
            }
            .widgetURL(PersonaLinks.open)
            .keylineTint(Brand.call)
        }
    }
}

/// How long the call has gone on, in a call's green, counting up by itself.
private struct CallTimer: View {
    let since: Date

    var body: some View {
        Text(timerInterval: since...Date.distantFuture, countsDown: false)
            .font(.system(size: 14, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(Brand.call)
            .frame(width: 44, alignment: .leading)
    }
}

/// The call being placed: a green ring that fills over the twenty seconds she
/// usually takes to join, drawn by the system with no updates from the app.
private struct Calling: View {
    let since: Date
    let size: CGFloat

    var body: some View {
        ProgressView(timerInterval: since...since.addingTimeInterval(20), countsDown: false) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .progressViewStyle(.circular)
        .tint(Brand.call)
        .frame(width: size, height: size)
        .accessibilityLabel("Calling Mira")
    }
}

/// Her face in a circle, for the compact island while she's on her way.
private struct Face: View {
    let size: CGFloat
    let file: String?

    var body: some View {
        Portrait(size: size, file: file, round: true)
    }
}

/// A video call, as the compact island shows one.
private struct CallGlyph: View {
    var body: some View {
        Image(systemName: "video.fill")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Brand.call)
    }
}

/// Beside her face: how long you've talked over her name; while she's on her
/// way, the call being placed over where she is; while she asks something, what
/// she's asking.
private struct CallTitle: View {
    let state: PersonaActivityAttributes.ContentState
    /// When she was called, for the ring while she's on her way.
    let since: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if state.question == nil, state.connectedAt == nil {
                HStack(spacing: 6) {
                    Calling(since: since, size: 12)
                    Text(state.demo ? "CALLING THE DEMO" : "CALLING")
                        .font(.system(size: 11, weight: .semibold))
                        .tracking(0.9)
                        .foregroundStyle(.white.opacity(0.5))
                }
                Text(state.line)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
            } else if let question = state.question {
                Text("MIRA ASKS")
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(0.9)
                    .foregroundStyle(.white.opacity(0.42))
                Text(question.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
            } else {
                Text(timerInterval: (state.connectedAt ?? since)...Date.distantFuture, countsDown: false)
                    .font(.system(size: 15, weight: .medium))
                    .monospacedDigit()
                    .foregroundStyle(.white.opacity(0.5))
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("Mira")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(.white)
                    if state.demo {
                        Text("DEMO")
                            .font(.system(size: 10, weight: .bold))
                            .tracking(0.8)
                            .foregroundStyle(.white.opacity(0.7))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.white.opacity(0.16), in: .capsule)
                    }
                }
            }
        }
    }
}

/// End, as a red capsule.
private struct EndButton: View {
    var body: some View {
        Button(intent: EndConversationIntent()) {
            Text("End")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 18)
                .frame(height: 32)
                .background(Brand.stop, in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("End")
    }
}

/// What a tap can do without a word: mute, ask two everyday things, or open her
/// app. The questions wait until she is there and listening.
private struct QuickActions: View {
    let muted: Bool

    var body: some View {
        HStack(spacing: 8) {
            Button(intent: MuteIntent()) {
                QuickLabel(title: muted ? "Unmute" : "Mute", symbol: muted ? "mic.fill" : "mic.slash.fill", lit: muted)
            }
            .accessibilityLabel(muted ? "Unmute" : "Mute")
            Button(intent: AskPersonaIntent(prompt: QuickAsk.today)) {
                QuickLabel(title: "Today", symbol: "calendar")
            }
            .accessibilityLabel("Ask what's on today")
            Button(intent: AskPersonaIntent(prompt: QuickAsk.weather)) {
                QuickLabel(title: "Weather", symbol: "cloud.sun.fill")
            }
            .accessibilityLabel("Ask about the weather")
            Link(destination: PersonaLinks.open) {
                QuickLabel(title: "Open", symbol: "arrow.up.forward.app")
            }
            .accessibilityLabel("Open Mira")
        }
        .buttonStyle(.plain)
    }
}

/// One quick action: a symbol beside its name in a capsule, white when it's on.
private struct QuickLabel: View {
    let title: String
    let symbol: String
    var lit = false

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: symbol)
                .font(.system(size: 12, weight: .semibold))
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(lit ? Color.black : .white)
        .frame(maxWidth: .infinity, minHeight: 36)
        .background(lit ? Color.white : Color.white.opacity(0.16), in: .capsule)
    }
}

/// Her face, a rounded square: her latest frame from the app, or her portrait
/// from the assets until there is one. Each new frame fades in over the last,
/// so the pictures read as slow motion rather than a slideshow.
private struct Portrait: View {
    let size: CGFloat
    let file: String?
    var round = false

    var body: some View {
        ZStack {
            Frame(file: file)
                .id(file ?? "portrait")
                .transition(.opacity)
        }
        .animation(.easeInOut(duration: 1.2), value: file)
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: round ? size / 2 : size * 0.24, style: .continuous))
    }
}

/// One picture of her: the frame the app wrote, or her portrait from the assets.
private struct Frame: View {
    let file: String?

    var body: some View {
        if let file, let data = IslandPortrait.load(file), let frame = UIImage(data: data) {
            Image(uiImage: frame)
                .resizable()
                .scaledToFill()
        } else {
            Image("PersonaPortrait")
                .resizable()
                .scaledToFill()
        }
    }
}

/// The answers her question can take in the island; a question with none
/// opens the app, where its control waits.
private struct Answers: View {
    let question: PersonaActivityAttributes.ContentState.Question

    var body: some View {
        if question.answers.isEmpty {
            Link(destination: PersonaLinks.open) {
                Label("Open to answer", systemImage: "arrow.up.forward.app")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.black)
                    .frame(maxWidth: .infinity, minHeight: 38)
                    .background(Color.white, in: .capsule)
            }
        } else {
            HStack(spacing: 8) {
                ForEach(Array(question.answers.enumerated()), id: \.offset) { index, answer in
                    let last = index == question.answers.count - 1
                    Button(intent: AnswerIntent(question: question.id, answer: index)) {
                        Text(answer)
                            .font(.system(size: 14, weight: .semibold))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                            .foregroundStyle(last ? Color.black : .white)
                            .frame(maxWidth: .infinity, minHeight: 38)
                            .background(last ? Color.white : Color.white.opacity(0.16), in: .capsule)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

/// The Lock Screen's banner: the opened island's call, on the Lock Screen's own black.
private struct LockScreenCall: View {
    let state: PersonaActivityAttributes.ContentState
    let since: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 14) {
                Portrait(size: state.question == nil ? 72 : 52, file: state.portrait)
                CallTitle(state: state, since: since)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .frame(height: state.question == nil ? 72 : nil)
                EndButton()
            }
            if let question = state.question {
                Answers(question: question)
            } else {
                QuickActions(muted: state.muted)
            }
        }
        .padding(16)
    }
}
