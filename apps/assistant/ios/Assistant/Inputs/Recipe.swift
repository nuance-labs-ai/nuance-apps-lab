import Foundation

/// A recipe she laid out from what the person showed her or asked for:
/// amounts that rescale with the servings, and steps, some with how long they take.
nonisolated struct Recipe: Equatable, Sendable {
    nonisolated struct Ingredient: Equatable, Sendable {
        /// How much for the recipe's own servings; nil for "salt, to taste".
        let amount: Double?
        let unit: String?
        let item: String

        /// Reads "200 g | spaghetti", "2 | lemons, zest and juice", or just "salt, to taste".
        static func read(_ line: String) -> Ingredient? {
            let parts = line.components(separatedBy: " | ").map { $0.trimmingCharacters(in: .whitespaces) }
            guard let item = parts.last.map({ InputRequest.clip($0, 60) }), !item.isEmpty else { return nil }
            guard parts.count > 1, let measure = parts.first, let (amount, unit) = Recipe.measure(measure) else {
                return Ingredient(amount: nil, unit: nil, item: InputRequest.clip(parts.joined(separator: " "), 60))
            }
            return Ingredient(amount: amount, unit: unit, item: item)
        }

        /// The ingredient with its amount multiplied by `scale`: "300 g spaghetti".
        func line(scale: Double = 1) -> String {
            guard let amount else { return item }
            return [Recipe.amount(amount * scale), unit, item].compactMap { $0 }.joined(separator: " ")
        }
    }

    nonisolated struct Step: Equatable, Sendable {
        let text: String
        /// How long the step takes, for its timer; nil when it has no time.
        let minutes: Double?

        /// Reads "Boil the spaghetti in salted water | 9", or a step with no time.
        static func read(_ line: String) -> Step? {
            var parts = line.components(separatedBy: " | ").map { $0.trimmingCharacters(in: .whitespaces) }
            var minutes: Double?
            if parts.count > 1, let last = parts.last, let value = Double(last), value > 0, value <= 24 * 60 {
                minutes = value
                parts.removeLast()
            }
            let text = parts.joined(separator: " ")
            return text.isEmpty ? nil : Step(text: InputRequest.clip(text, 140), minutes: minutes)
        }
    }

    let title: String
    let servings: Int
    let ingredients: [Ingredient]
    let steps: [Step]

    static let maxIngredients = 20
    static let maxSteps = 12

    /// The first step with a time, and its place from 0: the one a timer is offered for.
    var timedStep: (index: Int, minutes: Double)? {
        steps.enumerated().first { $0.element.minutes != nil }.map { ($0.offset, $0.element.minutes ?? 0) }
    }

    /// Reads a `show_recipe` call's arguments. A failure's message goes back as the call's result, for her to fix the call.
    static func read(_ arguments: JSON) -> Result<Recipe, ToolFailure> {
        guard let title = arguments.text("title") else {
            return .failure(ToolFailure("show_recipe needs a title: the dish's name."))
        }
        let ingredients = (arguments["ingredients"]?.array ?? []).compactMap(\.string).compactMap(Ingredient.read)
        let steps = (arguments["steps"]?.array ?? []).compactMap(\.string).compactMap(Step.read)
        guard !ingredients.isEmpty || !steps.isEmpty else {
            return .failure(ToolFailure("show_recipe needs its ingredients or its steps."))
        }
        let servings = arguments.number("servings").map { Int($0.rounded()) }.flatMap { (1...50).contains($0) ? $0 : nil } ?? 2
        return .success(Recipe(title: InputRequest.clip(title, 60), servings: servings,
                               ingredients: Array(ingredients.prefix(maxIngredients)), steps: Array(steps.prefix(maxSteps))))
    }

    /// "200 g" as 200 and "g"; "2" as 2 and no unit; "1/2 cup" and "1½ cups" too. Nil when it starts with no number.
    static func measure(_ text: String) -> (Double, String?)? {
        let fractions: [Character: Double] = ["½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1.0 / 3, "⅔": 2.0 / 3]
        var digits = "", rest = Substring(text)
        while let first = rest.first, first.isNumber && fractions[first] == nil || first == "." || first == "/" {
            digits.append(first)
            rest = rest.dropFirst()
        }
        var value: Double?
        if digits.contains("/") {
            let pair = digits.split(separator: "/").compactMap { Double($0) }
            if pair.count == 2, pair[1] > 0 { value = pair[0] / pair[1] }
        } else if !digits.isEmpty {
            value = Double(digits)
        }
        if let first = rest.first, let fraction = fractions[first] {
            value = (value ?? 0) + fraction
            rest = rest.dropFirst()
        }
        guard let value, value > 0, value < 100_000 else { return nil }
        let unit = rest.trimmingCharacters(in: .whitespaces)
        return (value, unit.isEmpty ? nil : InputRequest.clip(unit, 12))
    }

    /// An amount as a cook writes it: 300, 1½, 0.3.
    static func amount(_ value: Double) -> String {
        let whole = value.rounded(.down)
        let rest = value - whole
        if abs(value - value.rounded()) < 0.02 { return String(Int(value.rounded())) }
        if abs(rest - 0.5) < 0.02 { return whole == 0 ? "½" : "\(Int(whole))½" }
        if abs(rest - 0.25) < 0.02 { return whole == 0 ? "¼" : "\(Int(whole))¼" }
        if abs(rest - 0.75) < 0.02 { return whole == 0 ? "¾" : "\(Int(whole))¾" }
        return value.formatted(.number.precision(.fractionLength(0...1)))
    }

    /// Minutes as a timer shows them: "9:00", "1:30:00".
    static func clock(_ minutes: Double) -> String {
        let seconds = Int((minutes * 60).rounded())
        let (hours, rest) = (seconds / 3_600, seconds % 3_600)
        return hours > 0 ? String(format: "%d:%02d:%02d", hours, rest / 60, rest % 60) : String(format: "%d:%02d", rest / 60, rest % 60)
    }
}
