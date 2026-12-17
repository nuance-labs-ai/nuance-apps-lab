import Foundation

/// `show_recipe`: the recipe as a sheet to use, waiting like `ask`. Starting its
/// timer from the sheet starts a real one through the toolbox's own `timer`,
/// so she never sets another.
enum RecipeTool {
    static func run(_ call: ToolCall, on surface: ToolSurface, toolbox: Toolbox) async -> ToolOutput {
        let recipe: Recipe
        switch Recipe.read(call.arguments ?? [:]) {
        case .failure(let failure): return failure.output
        case .success(let read): recipe = read
        }
        let request = InputRequest.recipe(recipe, id: call.callId)
        let answer = await surface.ask(request)
        guard case .startedTimer(let step, let minutes) = answer else { return answer.output(for: request) }
        let label = InputRequest.clip(recipe.title, 30)
        let timer = ToolCall(callId: call.callId + "-timer", name: ToolName.timer.rawValue,
                             arguments: ["action": "start", "seconds": .number((minutes * 60).rounded()), "label": .string(label)],
                             delegationId: call.delegationId)
        let started = await toolbox.run(timer, on: surface)
        if case .text(let text) = started, JSON.parse(text)?["error"] != nil { return started }
        return .json(["started_timer": ["step": .number(Double(step + 1)), "minutes": .number(minutes), "label": .string(label)],
                      "set_on_the_phone": true])
    }
}
