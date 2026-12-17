import Foundation
import LiveKit

/// The offline demo: her side of a conversation played from `DemoScenario`s,
/// sending the events a live session sends (phases, words, tool calls, voice
/// levels), so every screen and control can be seen without a token server.
/// Nothing it does leaves the phone.
final class DemoSession: ConversationDriver {
    private(set) var phase: LiveSession.Phase = .idle
    var onPhase: (LiveSession.Phase) -> Void = { _ in }
    var onLine: (LiveSession.Line) -> Void = { _ in }
    var onToolCall: (ToolCall) async -> ToolOutput = { _ in .failure("No tools.") }
    var onTasks: (_ active: Int) -> Void = { _ in }
    var onVideo: (RemoteVideoTrack) -> Void = { _ in }
    var onSpeaking: (_ persona: Float, _ user: Float) -> Void = { _, _ in }
    var onReplyDone: () -> Void = {}

    /// A scenario to play once she has greeted, as if the person asked for it.
    private let opening: DemoScenario?
    /// How fast her words come: 1 is speech; screenshots run faster.
    private let pace: Double
    private var playing: Task<Void, Never>?
    private var lineCount = 0
    private var callCount = 0
    private var ended = false

    init(opening: DemoScenario? = nil, pace: Double = 1) {
        self.opening = opening
        self.pace = pace
    }

    func start(opening _: String?) async throws {
        set(.starting)
        await wait(0.5)
        set(.preparing)
        await wait(0.45)
        set(.joining)
        await wait(0.35)
        guard !ended else { return }
        set(.live)
        playing = Task { [weak self] in
            guard let self else { return }
            await self.wait(0.5)
            await self.say("Hey, I'm here.")
            if let scenario = self.opening {
                await self.wait(0.9)
                await self.hear(scenario.request)
                await self.play(scenario)
            }
        }
    }

    func end() async {
        guard !ended else { return }
        ended = true
        playing?.cancel()
        onSpeaking(0, 0)
        set(.ended(reason: "close_requested", message: nil))
    }

    func note(_ text: String, revise: Bool) {}

    func setMicrophoneMuted(_ muted: Bool) {}

    /// Typed words: the scenario they ask for, or a pointer to what the demo can do.
    func typed(_ text: String) {
        guard !ended else { return }
        let previous = playing
        playing = Task { [weak self] in
            previous?.cancel()
            guard let self else { return }
            await self.wait(0.6)
            if let scenario = DemoScenario.matching(text) {
                await self.play(scenario)
            } else {
                await self.say("In the demo I can do a few things on your phone. Try one of the suggestions.")
            }
        }
    }

    // MARK: Playing a scenario

    private func play(_ scenario: DemoScenario) async {
        var memory = DemoMemory()
        var working = false
        for step in scenario.steps {
            guard !Task.isCancelled, !ended else { return }
            switch step {
            case .say(let words):
                if working { onTasks(0); working = false }
                await say(words)
            case .sayFrom(let words):
                if working { onTasks(0); working = false }
                await say(words(memory))
            case .pause(let seconds):
                await wait(seconds)
            case .call(let name, let arguments):
                if !working { onTasks(1); working = true }
                await wait(0.7)
                callCount += 1
                let call = ToolCall(callId: "demo-\(callCount)", name: name, arguments: arguments(memory), delegationId: "demo")
                let output = await onToolCall(call)
                memory.record(name, output)
                if name == "ask", memory.stopped {
                    onTasks(0)
                    await say(memory.last("ask")?["dismissed"] != nil ? "Okay, I've left it." : "Got it. In the demo I'll leave it there.")
                    return
                }
            }
        }
        if working { onTasks(0) }
    }

    /// Her words arrive a few at a time while her voice plays, as a live session sends them.
    private func say(_ words: String) async {
        let line = newLine(.persona)
        let speaking = Task { [weak self] in await self?.voice(persona: true) }
        var text = ""
        for word in words.split(separator: " ") {
            guard !Task.isCancelled, !ended else { break }
            text += (text.isEmpty ? "" : " ") + word
            onLine(LiveSession.Line(id: line, role: .persona, text: text, isFinal: false))
            await wait(0.2 + 0.03 * Double(word.count))
        }
        speaking.cancel()
        onSpeaking(0, 0)
        onLine(LiveSession.Line(id: line, role: .persona, text: words, isFinal: true))
        onReplyDone()
    }

    /// The person's words, as the session's transcript would bring them.
    private func hear(_ words: String) async {
        let line = newLine(.user)
        let speaking = Task { [weak self] in await self?.voice(persona: false) }
        var text = ""
        for word in words.split(separator: " ") {
            guard !Task.isCancelled, !ended else { break }
            text += (text.isEmpty ? "" : " ") + word
            onLine(LiveSession.Line(id: line, role: .user, text: text, isFinal: false))
            await wait(0.17 + 0.02 * Double(word.count))
        }
        speaking.cancel()
        onSpeaking(0, 0)
        onLine(LiveSession.Line(id: line, role: .user, text: words, isFinal: true))
        await wait(0.4)
    }

    /// A voice's loudness, rising and falling like speech, until cancelled.
    private func voice(persona: Bool) async {
        let start = Date.now
        while !Task.isCancelled {
            let t = Date.now.timeIntervalSince(start)
            let syllables = abs(sin(t * 9.3)) * 0.6 + abs(sin(t * 3.7 + 1)) * 0.4
            let level = Float(0.12 + 0.5 * syllables)
            if persona { onSpeaking(level, 0) } else { onSpeaking(0, level) }
            try? await Task.sleep(for: .milliseconds(70))
        }
    }

    private func newLine(_ role: LiveSession.Line.Role) -> Int {
        lineCount += 1
        return lineCount
    }

    private func wait(_ seconds: Double) async {
        try? await Task.sleep(for: .seconds(seconds / pace))
    }

    private func set(_ next: LiveSession.Phase) {
        phase = next
        onPhase(next)
    }
}
