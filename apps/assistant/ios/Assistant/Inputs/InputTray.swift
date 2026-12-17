import SwiftUI

/// The control she asked for, risen from the bottom on a white card:
/// its question, the control drawn for its kind, and a way to close it.
/// Pull it down to close it.
struct InputTray: View {
    let request: InputRequest
    let conversation: Conversation
    @State private var arrived = false
    @State private var pull: CGFloat = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(request.outgoing?.label ?? (request.kind == .recipe ? "RECIPE" : "MIRA ASKS"))
                        .font(Face.label(10))
                        .tracking(0.9)
                        .foregroundStyle(Palette.inkTertiary)
                    Text(Typeset.curly(request.title))
                        .font(Face.ui(22, .semibold))
                        .foregroundStyle(Palette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let detail = request.detail {
                        Text(Typeset.curly(detail))
                            .font(Face.ui(15))
                            .foregroundStyle(Palette.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 0)
                Button {
                    conversation.answer(request, with: .dismissed)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(Palette.inkSecondary)
                        .frame(width: 30, height: 30)
                        .background(Palette.fill, in: .circle)
                }
                .accessibilityLabel("Close")
            }
            Group {
                if let recipe = request.recipe {
                    RecipeSheet(recipe: recipe, conversation: conversation) { answer in
                        conversation.answer(request, with: answer)
                    }
                } else if let draft = request.outgoing {
                    OutgoingSheet(draft: draft) { answer in
                        conversation.answer(request, with: answer)
                    }
                } else {
                    InputBody(request: request) { answer in
                        conversation.answer(request, with: answer)
                    }
                }
            }
            .opacity(arrived ? 1 : 0)
            .offset(y: arrived ? 0 : 18)
        }
        .padding(.horizontal, Spacing.inset)
        .padding(.top, 24)
        .padding(.bottom, Spacing.inset)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ConcentricRectangle(corners: .concentric(minimum: 30), isUniform: false)
                .fill(Palette.card)
                .cardShadow(1.2)
        }
        .overlay(alignment: .top) {
            Capsule()
                .fill(Palette.fillStrong)
                .frame(width: 36, height: 5)
                .padding(.top, 7)
        }
        .offset(y: max(0, pull))
        .gesture(
            DragGesture(minimumDistance: 14)
                .onChanged { pull = $0.translation.height }
                .onEnded { value in
                    if value.translation.height > 110 || value.predictedEndTranslation.height > 260 {
                        conversation.answer(request, with: .dismissed)
                    } else {
                        withAnimation(Motion.settle) { pull = 0 }
                    }
                }
        )
        .onAppear {
            withAnimation(Motion.rise.delay(0.08)) { arrived = true }
        }
    }
}

/// The control for a request's kind. `answer` is called once, with what the person gave.
struct InputBody: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void

    var body: some View {
        switch request.kind {
        case .choice: OptionList(request: request, multiple: false, answer: answer)
        case .multiChoice: OptionList(request: request, multiple: true, answer: answer)
        case .text: TextInput(request: request, answer: answer)
        case .number: NumberInput(request: request, answer: answer)
        case .slider: SliderInput(request: request, answer: answer)
        case .date, .time, .dateTime: WhenInput(request: request, answer: answer)
        case .duration: DurationInput(request: request, answer: answer)
        case .confirm: ConfirmInput(request: request, answer: answer)
        case .contact: ContactInput(request: request, answer: answer)
        case .photo: PhotoInput(request: request, answer: answer)
        case .location: LocationInput(request: request, answer: answer)
        case .rating: RatingInput(request: request, answer: answer)
        // Drawn by the tray: the recipe needs the conversation its list and timer use.
        case .recipe, .outgoing: EmptyView()
        }
    }
}

// MARK: Shared parts

/// The main button: a black pill, the island's colour, unmistakable.
struct PrimaryButton: View {
    let title: String
    var symbol: String?
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let symbol { Image(systemName: symbol).font(.system(size: 15, weight: .bold)) }
                Text(title)
            }
            .font(Face.ui(17, .semibold))
            .foregroundStyle(enabled ? Color.white : Palette.inkTertiary)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(enabled ? Color.black : Palette.fillStrong, in: .capsule)
            .contentShape(.capsule)
        }
        .buttonStyle(Pressable())
        .disabled(!enabled)
    }
}

/// A quieter button beside the main one.
struct SecondaryButton: View {
    let title: String
    var symbol: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let symbol { Image(systemName: symbol).font(.system(size: 15, weight: .semibold)) }
                Text(title)
            }
            .font(Face.ui(17, .semibold))
            .foregroundStyle(Palette.ink)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(Palette.fill, in: .capsule)
            .contentShape(.capsule)
        }
        .buttonStyle(Pressable())
    }
}

/// Presses in a little, and springs back.
struct Pressable: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.88 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

/// A row of quick picks: grey chips, the chosen one black.
struct QuickPicks<Value: Hashable>: View {
    let picks: [(label: String, value: Value)]
    let chosen: Value?
    let pick: (Value) -> Void

    var body: some View {
        FlowLayout(spacing: 8, lineSpacing: 8) {
            ForEach(Array(picks.enumerated()), id: \.offset) { _, item in
                Button { pick(item.value) } label: {
                    Text(item.label)
                        .font(Face.ui(15, .semibold))
                        .foregroundStyle(chosen == item.value ? Color.white : Palette.ink)
                        .padding(.vertical, 10)
                        .padding(.horizontal, 15)
                        .background(chosen == item.value ? Color.black : Palette.fill, in: .capsule)
                }
                .buttonStyle(Pressable())
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: Choice

/// Options as large rows: tap one to answer, or several and Done. A picked row turns black.
struct OptionList: View {
    let request: InputRequest
    let multiple: Bool
    let answer: (InputAnswer) -> Void
    @State private var picked: Set<Int> = []
    @State private var shown = 0

    var body: some View {
        VStack(spacing: 8) {
            ForEach(request.options) { option in
                let on = picked.contains(option.id)
                Button { tap(option) } label: {
                    HStack(spacing: 14) {
                        ZStack {
                            Circle().fill(on ? Color.white : Palette.card)
                            if on {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 12, weight: .heavy))
                                    .foregroundStyle(.black)
                                    .transition(.scale.combined(with: .opacity))
                            } else {
                                Text("\(option.id + 1)")
                                    .font(Face.ui(13, .bold))
                                    .foregroundStyle(Palette.inkSecondary)
                            }
                        }
                        .frame(width: 30, height: 30)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Typeset.curly(option.label))
                                .font(Face.ui(17, .semibold))
                                .foregroundStyle(on ? Color.white : Palette.ink)
                                .multilineTextAlignment(.leading)
                            if let detail = option.detail {
                                Text(Typeset.curly(detail))
                                    .font(Face.ui(14))
                                    .foregroundStyle(on ? Palette.onIslandSecondary : Palette.inkSecondary)
                                    .multilineTextAlignment(.leading)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)
                    .frame(maxWidth: .infinity, minHeight: 58, alignment: .leading)
                    .background(on ? Color.black : Palette.fill, in: .rect(cornerRadius: 20, style: .continuous))
                    .contentShape(.rect(cornerRadius: 20))
                }
                .buttonStyle(Pressable())
                .opacity(shown > option.id ? 1 : 0)
                .offset(y: shown > option.id ? 0 : 14)
            }
            if multiple {
                PrimaryButton(title: picked.isEmpty ? "Done" : "Done (\(picked.count))") {
                    answer(.chose(request.options.filter { picked.contains($0.id) }))
                }
                .padding(.top, 6)
            }
        }
        .sensoryFeedback(.selection, trigger: picked)
        .task {
            // The rows arrive one after another, a beat apart.
            for index in request.options.indices {
                try? await Task.sleep(for: .milliseconds(index == 0 ? 90 : 45))
                withAnimation(Motion.rise) { shown = index + 1 }
            }
        }
    }

    private func tap(_ option: InputRequest.Option) {
        withAnimation(.spring(response: 0.25, dampingFraction: 0.75)) {
            if multiple {
                if picked.contains(option.id) { picked.remove(option.id) } else { picked.insert(option.id) }
            } else {
                picked = [option.id]
            }
        }
        guard !multiple else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(240))
            answer(.chose([option]))
        }
    }
}

// MARK: Text

/// Words to read and edit: her draft, ready to go, or an empty field to type in.
struct TextInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var words = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 14) {
            TextField("Type here", text: $words, axis: .vertical)
                .font(Face.ui(18))
                .foregroundStyle(Palette.ink)
                .lineLimit(2...8)
                .focused($focused)
                .padding(16)
                .background(Palette.fill, in: .rect(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(focused ? Palette.ink.opacity(0.25) : .clear))
            PrimaryButton(title: request.action, symbol: request.action.lowercased() == "send" ? "arrow.up" : nil,
                          enabled: !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                answer(.text(words.trimmingCharacters(in: .whitespacesAndNewlines)))
            }
        }
        .onAppear {
            words = request.text
            // An empty field wants typing at once; a draft is read first.
            if request.text.isEmpty { focused = true }
        }
    }
}

// MARK: Confirm

/// What she's about to do, and yes or no.
struct ConfirmInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void

    var body: some View {
        VStack(spacing: 14) {
            if !request.text.isEmpty {
                Text(Typeset.curly(request.text))
                    .font(Face.words(19))
                    .lineSpacing(3)
                    .foregroundStyle(Palette.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 16)
                    .padding(.leading, 20)
                    .padding(.trailing, 16)
                    .background(Palette.fill, in: .rect(cornerRadius: 20, style: .continuous))
                    .overlay(alignment: .leading) {
                        Capsule().fill(Color.black).frame(width: 3).padding(.vertical, 14).padding(.leading, 9)
                    }
            }
            HStack(spacing: 10) {
                SecondaryButton(title: "Not now") { answer(.confirmed(false)) }
                PrimaryButton(title: request.action, symbol: "checkmark") { answer(.confirmed(true)) }
            }
        }
    }
}

// MARK: Rating

/// One to five stars; a tap answers.
struct RatingInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var stars = 0

    var body: some View {
        HStack(spacing: 10) {
            ForEach(1...5, id: \.self) { value in
                Button {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.6)) { stars = value }
                    Task {
                        try? await Task.sleep(for: .milliseconds(320))
                        answer(.rating(value))
                    }
                } label: {
                    Image(systemName: value <= stars ? "star.fill" : "star")
                        .font(.system(size: 34, weight: .medium))
                        .foregroundStyle(value <= stars ? Brand.amber : Palette.inkTertiary)
                        .scaleEffect(value == stars ? 1.18 : 1)
                        .frame(maxWidth: .infinity, minHeight: 56)
                }
                .buttonStyle(Pressable())
                .accessibilityLabel("\(value) star\(value == 1 ? "" : "s")")
            }
        }
        .sensoryFeedback(.selection, trigger: stars)
        .onAppear { stars = Int(request.number) }
    }
}
