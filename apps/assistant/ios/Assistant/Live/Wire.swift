import Foundation

/// The Nuance Live wire's rules that need no room: the topics, the limits from
/// the API docs, the tool round trip's bookkeeping and the events we send.
nonisolated enum Wire {
    /// Events travel as JSON on the LiveKit topic named after the interface; this is
    /// the API's own name for it, used unless the mint answers with another.
    static let topic = "nuance_live"
    /// The session measures the link with pings on this one.
    static let clockTopic = "clock-sync"
    /// The most one data packet may carry; a larger event goes as a text stream.
    static let packetBytes = 64_000
    /// The most a tool result's text, or typed words, may be.
    static let outputChars = 24_000
    /// An append's content, or a `response.create`'s instructions.
    static let noteChars = 2_000
    /// Images in one tool result.
    static let imagesPerResult = 4

    static func clip(_ text: String, to limit: Int) -> String {
        guard text.count > limit else { return text }
        return String(text.prefix(limit - 60)) + " [cut to fit: the whole was \(text.count) characters]"
    }

    // MARK: Events we send

    static func functionOutput(_ call: ToolCall, _ output: ToolOutput) -> JSON {
        ["type": "response.item.create", "item": ["type": "function_call_output", "call_id": .string(call.callId), "output": output.wire]]
    }

    /// Asks her to speak now, or to carry on with the tool results just sent.
    static func respond(_ instructions: String? = nil, id: String? = nil) -> JSON {
        var event: [String: JSON] = ["type": "response.create"]
        if let instructions { event["response"] = ["instructions": .string(String(PhoneNumbers.redacted(instructions).prefix(noteChars)))] }
        if let id { event["event_id"] = .string(id) }
        return .object(event)
    }

    /// Quiet context: what just happened in the app. `revise` cuts a reply she has started and has her carry on with it.
    static func note(_ content: String, revise: Bool = false) -> JSON {
        ["type": "session.thinking.append", "delegation_id": .null, "content": .string(String(PhoneNumbers.redacted(content).prefix(noteChars))), "while_speaking": revise ? "revise" : "finish"]
    }

    /// The person's typed words. A `response.create` after it asks for her answer.
    static func typed(_ text: String) -> JSON {
        ["type": "response.item.create", "item": ["type": "message", "role": "user", "content": .string(clip(text, to: outputChars))]]
    }

    static let close: JSON = ["type": "session.close"]

    /// The answer to one of the room's clock-sync pings, in Unix seconds; nil for anything else on that topic.
    static func pong(_ ping: JSON, received: Double, sent: Double) -> JSON? {
        guard ping["type"]?.string == "clock_sync_ping" else { return nil }
        return ["type": "clock_sync_pong", "seq": ping["seq"] ?? .null, "t0": ping["t0"] ?? .null, "t1": .number(received), "t2": .number(sent)]
    }
}

/// One call she made to a tool of ours.
nonisolated struct ToolCall: Sendable, Equatable {
    let callId: String
    let name: String
    /// The parsed arguments, or nil when they weren't JSON.
    let arguments: JSON?
    let delegationId: String?

    /// Reads a `function_call` item. Empty arguments are an empty object.
    static func from(item: JSON, delegationId: String?) -> ToolCall {
        let raw = item["arguments"]?.string ?? ""
        let arguments: JSON? = raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [:] : JSON.parse(raw)
        return ToolCall(callId: item["call_id"]?.string ?? "", name: item["name"]?.string ?? "", arguments: arguments, delegationId: delegationId)
    }
}

/// What a tool answers: text (JSON text stays JSON), or text with pictures.
nonisolated enum ToolOutput: Sendable, Equatable {
    case text(String)
    /// Up to four JPEG or PNG `data:` URLs beside the text. She sees them.
    case parts(text: String, images: [String])

    static func json(_ value: JSON) -> ToolOutput { .text(value.text) }

    /// A call that failed: she reads the message and may try again.
    static func failure(_ message: String) -> ToolOutput { .json(["error": ["message": .string(String(message.prefix(1_000)))]]) }

    /// The `output` field of a `function_call_output` item, its phone numbers left out.
    var wire: JSON {
        switch self {
        case .text(let text):
            return .string(Wire.clip(PhoneNumbers.redacted(text), to: Wire.outputChars))
        case .parts(let text, let images):
            let words: JSON = ["type": "input_text", "text": .string(Wire.clip(PhoneNumbers.redacted(text), to: Wire.outputChars))]
            return .array([words] + images.prefix(Wire.imagesPerResult).map { ["type": "input_image", "image_url": .string($0)] })
        }
    }
}

/// Joins an event that arrives as consecutive `message.part` packets.
nonisolated struct PartJoiner {
    private var id: JSON?
    private var texts: [String] = []

    /// Adds one part; returns the whole event once its last part has come. A broken series is dropped.
    mutating func add(_ part: JSON) -> JSON? {
        let index = part["index"]?.int ?? -1
        if index == 0 {
            id = part["id"]
            texts = []
        }
        guard id != nil, part["id"] == id, index == texts.count else {
            reset()
            return nil
        }
        texts.append(part["text"]?.string ?? "")
        guard index >= (part["count"]?.int ?? 0) - 1 else { return nil }
        let whole = texts.joined()
        reset()
        return JSON.parse(whole)
    }

    mutating func reset() {
        id = nil
        texts = []
    }
}

/// The tool round trip's bookkeeping. She works a task in steps; a
/// step's calls arrive one by one, the step ends with `response.completed`,
/// and once it has and every call has a result, the results go back together.
nonisolated struct StepBook {
    struct Answer: Equatable {
        let call: ToolCall
        let output: ToolOutput
    }

    private struct Step {
        var calls: [ToolCall] = []
        var outputs: [String: ToolOutput] = [:]
        var complete = false
        var answered = false
    }

    /// Keyed by delegation id: a task has one step open at a time.
    private var steps: [String: Step] = [:]

    private func key(_ delegation: String?) -> String { delegation ?? "" }

    mutating func started(_ delegation: String?) {
        steps[key(delegation)] = Step()
    }

    mutating func called(_ call: ToolCall) {
        steps[key(call.delegationId), default: Step()].calls.append(call)
    }

    /// A call's result is ready. Returns the step's answers when this was the last thing it waited for.
    mutating func finished(_ call: ToolCall, with output: ToolOutput) -> [Answer]? {
        steps[key(call.delegationId), default: Step()].outputs[call.callId] = output
        return ready(key(call.delegationId))
    }

    /// The step is complete. Returns its answers when every call already has a result.
    mutating func completed(_ delegation: String?) -> [Answer]? {
        steps[key(delegation), default: Step()].complete = true
        return ready(key(delegation))
    }

    /// Whether a completed step called nothing: a task's last step is its answer.
    func calledNothing(_ delegation: String?) -> Bool {
        steps[key(delegation)].map { $0.complete && $0.calls.isEmpty } ?? false
    }

    /// The step failed: nothing more is owed for it.
    mutating func failed(_ delegation: String?) {
        steps[key(delegation), default: Step()].answered = true
    }

    private mutating func ready(_ key: String) -> [Answer]? {
        guard var step = steps[key], step.complete, !step.answered, !step.calls.isEmpty,
              step.calls.allSatisfy({ step.outputs[$0.callId] != nil })
        else { return nil }
        step.answered = true
        steps[key] = step
        return step.calls.compactMap { call in step.outputs[call.callId].map { Answer(call: call, output: $0) } }
    }
}
