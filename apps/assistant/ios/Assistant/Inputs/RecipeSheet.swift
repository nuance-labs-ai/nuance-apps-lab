import SwiftUI

/// A recipe laid out to use: servings that rescale every amount, ingredients to
/// tick off or send to Groceries, the steps with a timer on the one that has a
/// time, and one button that starts it. What they change here, she's told; the
/// timer answers the sheet, which gives way to her timer card.
struct RecipeSheet: View {
    let recipe: Recipe
    let conversation: Conversation
    let answer: (InputAnswer) -> Void

    @Environment(\.openURL) private var openURL
    @State private var servings: Int
    @State private var have: Set<Int> = []
    @State private var listed = false
    @State private var listing = false
    @State private var timersOff = false
    @State private var note: Note?
    @State private var told: Task<Void, Never>?
    @State private var noting: Task<Void, Never>?

    /// A line over the sheet's foot for a moment: what a button did, or that it couldn't.
    private struct Note: Equatable {
        let text: String
        let done: Bool
    }

    init(recipe: Recipe, conversation: Conversation, answer: @escaping (InputAnswer) -> Void) {
        self.recipe = recipe
        self.conversation = conversation
        self.answer = answer
        _servings = State(initialValue: recipe.servings)
    }

    private var scale: Double { Double(servings) / Double(recipe.servings) }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            // As tall as the recipe up to a limit, and a third of the screen at most, so her
            // square and her words keep their room above it; it scrolls past that.
            ScrollView { content }
                .scrollBounceBehavior(.basedOnSize)
                .containerRelativeFrame(.vertical) { screen, _ in
                    min(tallest, max(min(contentHeight, 140), (screen * 0.3).rounded()))
                }
                .overlay(alignment: .bottom) {
                    if let note {
                        pill(note)
                            .padding(.bottom, 10)
                            .transition(.opacity.combined(with: .offset(y: 10)))
                    }
                }
            if timersOff {
                timersOffRow
                    .transition(.opacity)
            }
            if let timed = recipe.timedStep {
                PrimaryButton(title: "Start the \(Recipe.amount(timed.minutes))-minute timer", symbol: "timer") {
                    start(timed.index, minutes: timed.minutes)
                }
            } else {
                PrimaryButton(title: "Done", symbol: "checkmark") { answer(.dismissed) }
            }
        }
        .onDisappear {
            told?.cancel()
            noting?.cancel()
        }
    }

    /// Roughly how tall the whole recipe is: rows of ingredients and steps, their headings and the list button.
    private var contentHeight: CGFloat {
        let ingredients = recipe.ingredients.isEmpty ? 0 : 44 + 40 * CGFloat(recipe.ingredients.count) + 34
        let steps = recipe.steps.isEmpty ? 0 : 50 + recipe.steps.reduce(CGFloat(0)) { $0 + ($1.text.count > 34 ? 62 : 44) }
        return ingredients + steps
    }

    private var tallest: CGFloat { min(contentHeight, 400) }

    private var content: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !recipe.ingredients.isEmpty { ingredients }
            if !recipe.steps.isEmpty { method.padding(.top, recipe.ingredients.isEmpty ? 0 : 18) }
        }
    }

    private var ingredients: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center) {
                SectionLabel("Ingredients")
                Spacer()
                stepper
            }
            .padding(.bottom, 6)
            ForEach(Array(recipe.ingredients.enumerated()), id: \.offset) { index, ingredient in
                Button {
                    withAnimation(Motion.settle) {
                        if have.contains(index) { have.remove(index) } else { have.insert(index) }
                    }
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: have.contains(index) ? "checkmark.square.fill" : "square")
                            .font(.system(size: 20, weight: .medium))
                            .foregroundStyle(have.contains(index) ? Palette.ink : Palette.inkTertiary)
                        Text(ingredient.line(scale: scale))
                            .font(Face.ui(16))
                            .foregroundStyle(Palette.ink)
                            .contentTransition(.numericText())
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 9)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(have.contains(index) ? .isSelected : [])
            }
            Button {
                Task { await addToGroceries() }
            } label: {
                Label(listed ? "Added to Groceries" : "Add to Groceries", systemImage: listed ? "checkmark" : "cart")
                    .font(Face.ui(15, .semibold))
                    .foregroundStyle(listed ? Palette.inkSecondary : Brand.blueBright)
            }
            .buttonStyle(.plain)
            .disabled(listed || listing)
            .padding(.top, 6)
        }
    }

    private var stepper: some View {
        HStack(spacing: 0) {
            Button { change(by: -1) } label: { Image(systemName: "minus").frame(width: 36, height: 34) }
                .disabled(servings <= 1)
            Text("\(servings) serving\(servings == 1 ? "" : "s")")
                .font(Face.ui(14, .semibold))
                .contentTransition(.numericText())
                .frame(minWidth: 86)
            Button { change(by: 1) } label: { Image(systemName: "plus").frame(width: 36, height: 34) }
                .disabled(servings >= 50)
        }
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Palette.ink)
        .background(Palette.fill, in: .capsule)
        .buttonStyle(.plain)
    }

    private var method: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionLabel("Method").padding(.bottom, 6)
            ForEach(Array(recipe.steps.enumerated()), id: \.offset) { index, step in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text("\(index + 1)")
                        .font(Face.ui(13, .bold))
                        .foregroundStyle(Palette.ink)
                        .frame(width: 26, height: 26)
                        .background(Palette.fill, in: .circle)
                        .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 5 }
                    Text(step.text)
                        .font(Face.ui(15))
                        .foregroundStyle(Palette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if let minutes = step.minutes, recipe.timedStep?.index == index {
                        Button {
                            start(index, minutes: minutes)
                        } label: {
                            Label(Recipe.clock(minutes), systemImage: "play.fill")
                                .font(Face.ui(14, .bold))
                                .foregroundStyle(Brand.call)
                                .padding(.horizontal, 12)
                                .frame(height: 32)
                                .overlay(Capsule().strokeBorder(Brand.call, lineWidth: 1.5))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Start a \(Recipe.amount(minutes))-minute timer")
                    }
                }
                .padding(.vertical, 9)
            }
        }
    }

    /// Why the timer didn't start, and the way to allow it.
    private var timersOffRow: some View {
        HStack(spacing: 10) {
            Image(systemName: "timer")
                .foregroundStyle(Palette.inkTertiary)
            // Settings names the permission Alarms.
            Text("Timers need Alarms on.")
                .foregroundStyle(Palette.inkSecondary)
            Spacer(minLength: 0)
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            }
            .fontWeight(.semibold)
            .foregroundStyle(Brand.blueBright)
            .buttonStyle(.plain)
        }
        .font(Face.ui(15))
    }

    private func pill(_ note: Note) -> some View {
        Label(note.text, systemImage: note.done ? "checkmark" : "exclamationmark.circle")
            .font(Face.ui(15, .semibold))
            .foregroundStyle(Palette.onIsland)
            .padding(.horizontal, 18)
            .frame(height: 44)
            .background(Color.black, in: .capsule)
    }

    /// Starts the step's timer once Mira may set timers; the first time, iOS asks the person.
    private func start(_ step: Int, minutes: Double) {
        Task {
            if conversation.mode == .live {
                let allowed = await Timers.allowed()
                guard allowed else {
                    withAnimation(Motion.settle) { timersOff = true }
                    return
                }
            }
            answer(.startedTimer(step: step, minutes: minutes))
        }
    }

    private func change(by delta: Int) {
        withAnimation(Motion.settle) { servings = min(max(servings + delta, 1), 50) }
        // She hears the new amounts once the person stops tapping.
        told?.cancel()
        told = Task {
            try? await Task.sleep(for: .seconds(1.2))
            guard !Task.isCancelled else { return }
            let lines = recipe.ingredients.map { $0.line(scale: scale) }.joined(separator: "; ")
            conversation.noteChange("They changed the recipe on their phone to \(servings) servings. It now reads: \(lines).")
        }
    }

    private func addToGroceries() async {
        listing = true
        let lines = recipe.ingredients.map { $0.line(scale: scale) }
        let added = await conversation.addToList(lines, list: "Groceries")
        withAnimation(Motion.settle) {
            listing = false
            listed = added
        }
        show(added ? Note(text: "\(lines.count) item\(lines.count == 1 ? "" : "s") added to Groceries", done: true)
                   : Note(text: "Couldn't add to Groceries", done: false))
    }

    private func show(_ shown: Note) {
        noting?.cancel()
        withAnimation(Motion.settle) { note = shown }
        noting = Task {
            try? await Task.sleep(for: .seconds(2.2))
            guard !Task.isCancelled else { return }
            withAnimation(Motion.settle) { note = nil }
        }
    }
}

/// A small grey heading inside a card.
private struct SectionLabel: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text.uppercased())
            .font(Face.label(10))
            .tracking(0.9)
            .foregroundStyle(Palette.inkTertiary)
    }
}
