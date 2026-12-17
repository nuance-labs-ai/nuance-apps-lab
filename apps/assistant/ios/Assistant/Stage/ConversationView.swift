import SwiftUI

/// A conversation on screen: her square under the island, large while what's
/// beneath her fits, and smaller at the top left, with the call beside her, when
/// it doesn't; past that, what's beneath her scrolls. Beneath her are her words
/// and what her tools did; at the bottom, the control she asked for,
/// rising into place, or the call's own buttons.
struct ConversationView: View {
    @Environment(AppModel.self) private var app
    @Bindable var conversation: Conversation
    let layout: StageLayout
    @State private var typing = false
    @State private var form: StageForm = .large
    /// The height of what's beneath her, as the current form sets it.
    @State private var need: CGFloat = 0
    /// The height beneath her square in the current form, down to the bottom's controls.
    @State private var room: CGFloat = 0

    /// The call bar is away, so the large form says what she's doing beneath her.
    private var showsStatus: Bool {
        conversation.input != nil || conversation.reading != nil || typing || conversation.holding
    }

    var body: some View {
        ZStack(alignment: .top) {
            StageView(conversation: conversation, layout: layout, form: form, emergence: app.emergence)
                .ignoresSafeArea()
                .gesture(pullBack)
                .opacity(app.tucked ? 0 : 1)

            if form == .medium {
                let beside = layout.beside
                CallPanel(conversation: conversation)
                    .frame(width: beside.width, height: beside.height, alignment: .topLeading)
                    .position(x: beside.midX, y: beside.midY)
                    .ignoresSafeArea()
                    .opacity(app.tucked ? 0 : Double(IslandMorph.smoothstep(0.6, 1, app.emergence)))
                    .transition(.opacity.combined(with: .offset(x: 16)))
            } else if conversation.mode == .demo {
                DemoMark()
                    .position(x: 46, y: layout.island.midY)
                    .ignoresSafeArea()
                    .opacity(Double(IslandMorph.smoothstep(0.6, 1, app.emergence)))
            }

            // Beneath her, then the bottom, so neither can cover the other: the bottom takes
            // its own height, and beneath her scrolls, in the medium form, in what's left
            // above it, never behind it. While a press floats her window, only her square
            // shows: the window's start.
            VStack(spacing: 12) {
                ScrollView {
                    beneath
                        .padding(.horizontal, Spacing.margin)
                        .padding(.bottom, 8)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { need = $0 }
                }
                .scrollDisabled(form == .large)
                .scrollBounceBehavior(.basedOnSize)
                .scrollIndicators(.hidden)
                .defaultScrollAnchor(.top, for: .sizeChanges)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { room = $0 }
                .opacity(app.floatingOut ? 0 : Double(IslandMorph.smoothstep(0.55, 1, app.emergence)))
                bottom
                    .padding(.horizontal, Spacing.float)
                    .fixedSize(horizontal: false, vertical: true)
                    .opacity(app.floatingOut ? 0 : Double(IslandMorph.smoothstep(0.5, 1, app.emergence)))
            }
            .padding(.top, layout.contentTop(form))
            .padding(.bottom, 6)
            .ignoresSafeArea(.container, edges: .top)
            .animation(Motion.reshape, value: form)
        }
        .onChange(of: need) { fit() }
        .onChange(of: room) { fit() }
        .onChange(of: conversation.holding) { fit() }
        .onChange(of: app.floatingOut) { fit() }
        // A draft that arrives while the composer is closed, as a link's does, opens it once
        // she's here to take it: the person sees the words, and sends them or closes it.
        .onChange(of: conversation.stage == .live && !conversation.draft.isEmpty, initial: true) { _, waiting in
            if waiting, !typing { withAnimation(Motion.settle) { typing = true } }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: conversation.input?.id)
        .sensoryFeedback(.success, trigger: conversation.receipts.last?.id)
    }

    /// Her square's form for what's beneath her now; large while a press floats her window.
    private func fit() {
        let next = app.floatingOut ? .large : layout.form(after: form, need: need, room: room,
                                                         extra: showsStatus ? StatusLine.space : 0,
                                                         holding: conversation.holding)
        guard next != form else { return }
        withAnimation(Motion.reshape) { form = next }
    }

    @ViewBuilder private var beneath: some View {
        VStack(alignment: .leading, spacing: 18) {
            // The medium form says this beside her.
            if form == .large, showsStatus {
                StatusLine(conversation: conversation)
                    .transition(.opacity)
            }
            if case .failed(let problem) = conversation.stage {
                Trouble(problem: problem, live: conversation.mode == .live)
            } else {
                Captions(conversation: conversation)
            }
            // A recipe sheet needs the room, and says on itself what it added.
            if conversation.input?.kind != .recipe {
                ReceiptStack(conversation: conversation)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var bottom: some View {
        if let input = conversation.input {
            InputTray(request: input, conversation: conversation)
                .id(input.id)
                .transition(.asymmetric(
                    insertion: .move(edge: .bottom).combined(with: .opacity).combined(with: .scale(scale: 0.96, anchor: .bottom)),
                    removal: .move(edge: .bottom).combined(with: .opacity)
                ))
        } else if let shared = conversation.reading {
            ReadingCard(shared: shared)
                .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if typing {
            VStack(spacing: 12) {
                Suggestions(conversation: conversation, inRow: true) {
                    withAnimation(Motion.settle) { typing = false }
                }
                Composer(draft: $conversation.draft) {
                    conversation.sendDraft()
                    withAnimation(Motion.settle) { typing = false }
                } close: {
                    withAnimation(Motion.settle) { typing = false }
                }
            }
            .transition(.move(edge: .bottom).combined(with: .opacity))
        } else if conversation.holding {
            // Between one control and the next: a quiet sign she's on it, and nothing to tap.
            HStack(spacing: 10) {
                Dots(color: Palette.ink)
                Text("Working on it")
                    .font(Face.ui(15, .medium))
                    .foregroundStyle(Palette.inkSecondary)
            }
            .padding(.vertical, 13)
            .padding(.horizontal, 20)
            .background(Palette.card, in: .capsule)
            .cardShadow(0.6)
            .padding(.bottom, 14)
            .transition(.opacity)
        } else if !conversation.stage.isOver {
            VStack(spacing: 14) {
                if showsSuggestions {
                    Suggestions(conversation: conversation)
                        .transition(.opacity.combined(with: .offset(y: 12)))
                }
                CallBar(conversation: conversation) {
                    withAnimation(Motion.settle) { typing = true }
                } end: {
                    Task { await app.end() }
                }
            }
            .transition(.opacity.combined(with: .offset(y: 30)))
        } else {
            SecondaryButton(title: "Close") { Task { await app.end() } }
                .frame(width: 160)
                .padding(.bottom, 12)
        }
    }

    /// Ideas until the person has said something; after that they live in the composer.
    private var showsSuggestions: Bool {
        guard conversation.stage == .live, conversation.activity == .listening || conversation.activity == .speaking else { return false }
        return !conversation.lines.contains { !$0.fromPersona }
    }

    /// Pull her up and she goes back into the island, still listening; let go early and she comes back out.
    private var pullBack: some Gesture {
        DragGesture(minimumDistance: 12)
            .onChanged { value in
                let up = min(0, value.translation.height)
                app.emergence = max(0.2, 1 + up / 420)
            }
            .onEnded { value in
                if value.translation.height < -90 || value.predictedEndTranslation.height < -260 {
                    Task { await app.collapse() }
                } else {
                    withAnimation(Motion.emerge) { app.emergence = 1 }
                }
            }
    }
}

/// The transcript's last two lines: hers in a serif, theirs in mono, and
/// answers given on a control as black chips, the island's own colour.
struct Captions: View {
    let conversation: Conversation

    /// Her latest words at display size while they're short, at a reading size once they run long.
    static func size(of words: String) -> CGFloat {
        words.count <= 80 ? 28 : 22
    }

    var body: some View {
        let shown = Array(conversation.lines.suffix(2))
        VStack(alignment: .leading, spacing: 16) {
            ForEach(shown) { line in
                let latest = shown.last?.id == line.id
                if line.fromPersona {
                    Text(Typeset.curly(line.text))
                        .font(Face.words(latest ? Self.size(of: line.text) : 19))
                        .foregroundStyle(latest ? Palette.ink : Palette.inkTertiary)
                        .lineSpacing(latest ? 4 : 2)
                        .lineLimit(latest ? 8 : 3)
                } else if line.fromControl {
                    HStack(spacing: 7) {
                        Image(systemName: "checkmark")
                            .font(.system(size: 12, weight: .heavy))
                        Text(Typeset.curly(line.text))
                            .lineLimit(2)
                    }
                    .font(Face.ui(15, .semibold))
                    .foregroundStyle(Palette.onIsland)
                    .padding(.vertical, 9)
                    .padding(.horizontal, 14)
                    .background(Color.black, in: .capsule)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                } else {
                    Text(Typeset.curly(line.text))
                        .font(Face.mono(14))
                        .foregroundStyle(latest ? Palette.inkSecondary : Palette.inkTertiary)
                        .lineLimit(3)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .multilineTextAlignment(.trailing)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(.easeOut(duration: 0.25), value: shown.map(\.id))
    }
}

/// A start that failed: what happened, and what to do.
struct Trouble: View {
    @Environment(AppModel.self) private var app
    let problem: String
    let live: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("COULDN'T START")
                .font(Face.label(11))
                .tracking(0.9)
                .foregroundStyle(Palette.inkTertiary)
            Text(problem)
                .font(Face.words(22))
                .foregroundStyle(Palette.ink)
            HStack(spacing: 10) {
                PrimaryButton(title: "Try again") { app.retry(demo: false) }
                if live {
                    SecondaryButton(title: "Use the demo") { app.retry(demo: true) }
                }
            }
        }
    }
}

/// The call's own buttons: type to her, her state with the microphone in the
/// middle (tap it to mute), and send her back.
struct CallBar: View {
    let conversation: Conversation
    let type: () -> Void
    let end: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            // What to give her besides her voice: a photo or a file, or typed words.
            HStack(spacing: 0) {
                AttachButton()
                Button(action: type) {
                    Image(systemName: "keyboard")
                        .font(.system(size: 19, weight: .medium))
                        .foregroundStyle(Palette.ink)
                        .frame(width: 48, height: 60)
                        .contentShape(.rect)
                }
                .buttonStyle(Pressable())
                .accessibilityLabel("Type to Mira")
            }
            .padding(.horizontal, 4)
            .background(Palette.card, in: .capsule)
            .cardShadow(0.8)

            Button { conversation.micMuted.toggle() } label: {
                HStack(spacing: 12) {
                    Image(systemName: conversation.micMuted ? "mic.slash.fill" : "mic.fill")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(conversation.micMuted ? Palette.stop : Palette.onIsland)
                        .contentTransition(.symbolEffect(.replace))
                        .frame(width: 20)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(conversation.micMuted ? "Muted" : state)
                            .font(Face.ui(15, .semibold))
                            .foregroundStyle(Palette.onIsland)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                            .contentTransition(.opacity)
                        if let started = conversation.startedAt {
                            Text(timerInterval: started...Date.distantFuture, countsDown: false)
                                .font(Face.mono(12))
                                .foregroundStyle(Palette.onIslandTertiary)
                        }
                    }
                    Spacer(minLength: 4)
                    Signal(conversation: conversation)
                        .frame(width: 30, height: 20)
                }
                .padding(.horizontal, 16)
                .frame(height: 60)
                .frame(maxWidth: .infinity)
                .background(Color.black, in: .capsule)
                .cardShadow(0.8)
            }
            .buttonStyle(Pressable())
            .accessibilityLabel(conversation.micMuted ? "Unmute" : "Mute")
            .animation(.easeInOut(duration: 0.2), value: state)

            Button(action: end) {
                Image(systemName: "xmark")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 60, height: 60)
                    .background(Palette.stop, in: .circle)
                    .cardShadow(0.8)
            }
            .buttonStyle(Pressable())
            .accessibilityLabel("End")
        }
        .padding(.horizontal, 2)
        .padding(.bottom, 8)
    }

    private var state: String {
        PersonaActivityAttributes.ContentState.Mode(rawValue: conversation.activity.rawValue)?.words ?? ""
    }
}

/// Things to ask her, as white chips: in whole rows, none running off the screen,
/// or, over the keyboard, in one row to swipe through.
struct Suggestions: View {
    let conversation: Conversation
    var inRow = false
    var asked: () -> Void = {}

    var body: some View {
        if inRow {
            ScrollView(.horizontal) {
                HStack(spacing: 8) { chips }
                    .padding(.horizontal, Spacing.margin - Spacing.float)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Spacing.float)
        } else {
            // Six, in three whole rows; the rest are a typed request away.
            FlowLayout(spacing: 8, lineSpacing: 8) { chips }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Spacing.margin - Spacing.float)
        }
    }

    private var chips: some View {
        ForEach(DemoScenario.chips) { scenario in
            Button(Typeset.curly(scenario.chip)) {
                conversation.type(scenario.request)
                asked()
            }
            .font(Face.ui(15, .medium))
            .foregroundStyle(Palette.ink)
            .padding(.vertical, 10)
            .padding(.horizontal, 15)
            .background(Palette.card, in: .capsule)
            .overlay(Capsule().strokeBorder(Palette.line))
            .buttonStyle(Pressable())
        }
    }
}

/// Typing to her: a field above the keyboard.
struct Composer: View {
    @Binding var draft: String
    let send: () -> Void
    let close: () -> Void
    @FocusState private var focused: Bool

    private var empty: Bool { draft.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        HStack(alignment: .bottom, spacing: 10) {
            Button(action: close) {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Palette.ink)
                    .frame(width: 48, height: 48)
                    .background(Palette.card, in: .circle)
                    .cardShadow(0.6)
            }
            .buttonStyle(Pressable())
            .accessibilityLabel("Stop typing")
            HStack(alignment: .bottom) {
                TextField("Ask Mira", text: $draft, axis: .vertical)
                    .font(Face.ui(17))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1...4)
                    .focused($focused)
                    .submitLabel(.send)
                    .onSubmit(submit)
                    .padding(.vertical, 13)
                Button(action: submit) {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 36, height: 36)
                        .background(empty ? Palette.fillStrong : Color.black, in: .circle)
                }
                .disabled(empty)
                .padding(.bottom, 6)
                .accessibilityLabel("Send")
            }
            .padding(.leading, 18)
            .padding(.trailing, 6)
            .background(Palette.card, in: .rect(cornerRadius: 24))
            .cardShadow(0.6)
        }
        .padding(.bottom, 4)
        .onAppear { focused = true }
    }

    private func submit() {
        guard !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        send()
    }
}

/// What they gave her, on a white card while she reads it, until what she makes
/// of it rises in its place: the picture or a file's first page, or a text
/// file's first lines.
private struct ReadingCard: View {
    let shared: Shared

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Text(label)
                    .font(Face.label(10))
                    .tracking(0.9)
                    .foregroundStyle(Palette.inkTertiary)
                Spacer(minLength: 0)
                Dots(color: Palette.ink)
                Text("Reading it")
                    .font(Face.ui(14, .medium))
                    .foregroundStyle(Palette.inkSecondary)
            }
            if let name = shared.name {
                Text(name + (shared.pages.map { $0 == 1 ? " · 1 page" : " · \($0) pages" } ?? ""))
                    .font(Face.ui(16, .semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let preview = shared.preview {
                Image(uiImage: preview)
                    .resizable()
                    .scaledToFit()
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Palette.line))
                    .frame(maxHeight: shared.kind == .screenshot ? 340 : 230)
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("What Mira is reading")
            } else if let words = shared.text {
                Text(words)
                    .font(Face.mono(13))
                    .foregroundStyle(Palette.inkSecondary)
                    .lineLimit(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(14)
                    .background(Palette.room, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
        }
        .padding(Spacing.inset)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
        .cardShadow(1.2)
    }

    private var label: String {
        switch shared.kind {
        case .screenshot: "YOUR SCREENSHOT"
        case .photo: "YOUR PHOTO"
        case .file: "YOUR FILE"
        }
    }
}
