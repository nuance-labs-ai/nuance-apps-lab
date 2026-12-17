import LiveKit
import Observation
import SwiftUI

/// One time Mira is called up: her side (a live session or the demo), the
/// controls she puts in front of the person, and what her tools did.
/// Screens read it; only its driver and the person's answers change it.
@Observable
final class Conversation: ToolSurface {
    enum Stage: Equatable {
        case connecting(String)
        case live
        case ended(String)
        case failed(String)

        var isOver: Bool {
            switch self {
            case .ended, .failed: true
            default: false
            }
        }
    }

    /// What she is doing, for the stage's band, her light and the Live Activity.
    enum Activity: String, Equatable {
        case connecting, listening, speaking, thinking, asking
    }

    struct Line: Identifiable, Equatable {
        let id: Int
        let fromPersona: Bool
        var text: String
        var isFinal: Bool
        /// An answer given on a control rather than said.
        var fromControl = false
    }

    enum Mode: String {
        case live, demo
    }

    let mode: Mode
    private(set) var stage: Stage = .connecting("Calling Mira")
    /// The few words of the stage while she's on her way, short enough for her live window; nil once she's here.
    private(set) var arriving: String? = "Calling Mira"
    private(set) var lines: [Line] = []
    /// Controls waiting for an answer, oldest first; the first is the one shown.
    private(set) var inputs: [InputRequest] = []
    /// What her tools did, newest last.
    private(set) var receipts: [Receipt] = []
    private(set) var personaVideo: RemoteVideoTrack?
    /// Her voice's loudness, 0 to 1, and the person's.
    private(set) var personaLevel: Double = 0
    private(set) var userLevel: Double = 0
    private(set) var working = false
    /// When she went live, for the call's clock.
    private(set) var startedAt: Date?
    /// Just after an answer, while she may ask the next thing: the stage stays gathered.
    private(set) var holding = false
    /// A text waiting in Messages for the person to send.
    var composing: MessageDraft?
    /// The composer's words, not yet sent: what the person is typing, or what a
    /// link offered. They reach her only through `sendDraft`.
    var draft = ""
    /// What the person last gave her to look at, for `look_at_picture`: the screenshot
    /// she was called up with, or a photo or a file shared in the app.
    var shared: Shared? {
        didSet { if shared?.id != oldValue?.id { sharedLooked = false } }
    }
    /// What they gave her, on screen while she reads it, until what she makes of it arrives.
    var reading: Shared?
    /// `look_at_picture` has handed her what they gave her.
    private(set) var sharedLooked = false

    func sharedSeen() { sharedLooked = true }
    /// Her first turn's note: greet, or, with a picture, look at it first.
    var opening = "Greet them as your prompt says, in a few words, then listen."
    var micMuted = false {
        didSet { driver.setMicrophoneMuted(micMuted) }
    }

    @ObservationIgnored private let driver: ConversationDriver
    @ObservationIgnored private let toolbox: Toolbox
    @ObservationIgnored private var waiting: [String: CheckedContinuation<InputAnswer, Never>] = [:]
    @ObservationIgnored private var composeWaiting: CheckedContinuation<MessageOutcome, Never>?
    @ObservationIgnored private var ownLines = 0
    @ObservationIgnored private var server: URL?
    @ObservationIgnored private var releasing: Task<Void, Never>?
    /// Each running timer's card, waiting to leave when its time is up.
    @ObservationIgnored private var retiring: [Receipt.ID: Task<Void, Never>] = [:]
    @ObservationIgnored private var lastHeard = Date.distantPast

    init(mode: Mode, driver: ConversationDriver, toolbox: Toolbox, server: URL? = nil) {
        self.mode = mode
        self.driver = driver
        self.toolbox = toolbox
        self.server = server
    }

    // MARK: What screens read

    var activity: Activity {
        if case .connecting = stage { return .connecting }
        if !inputs.isEmpty { return .asking }
        if personaLevel > 0.01 { return .speaking }
        if working { return .thinking }
        return .listening
    }

    /// Her latest words.
    var personaCaption: String? {
        lines.last(where: \.fromPersona)?.text.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
    }

    /// The person's words while they are newer than hers.
    var userCaption: Line? {
        guard let last = lines.last, !last.fromPersona, !last.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return last
    }

    var input: InputRequest? { inputs.first }

    // MARK: Starting and ending

    func start() async {
        driver.onPhase = { [weak self] in self?.phaseChanged($0) }
        driver.onLine = { [weak self] in self?.lineChanged($0) }
        driver.onToolCall = { [weak self] call in
            guard let self else { return .failure("The conversation is over.") }
            let output = await self.toolbox.run(call, on: self)
            #if DEBUG
            Log.line("result \(call.name): \(output.logLine)")
            #endif
            return output
        }
        driver.onTasks = { [weak self] active in
            withAnimation(Motion.settle) {
                self?.working = active > 0
                if active == 0 { self?.release() }
            }
            #if DEBUG
            if active == 0 { self?.scheduleScript() }
            #endif
        }
        driver.onVideo = { [weak self] track in self?.personaVideo = track }
        driver.onSpeaking = { [weak self] persona, user in
            self?.personaLevel = Double(persona)
            self?.userLevel = Double(user)
        }
        driver.onReplyDone = { [weak self] in self?.replied() }
        do {
            try await driver.start(opening: opening)
            driver.setMicrophoneMuted(micMuted)
        } catch let error as URLError {
            stage = .failed(Self.unreachable(server, error))
        } catch let error as APIError {
            stage = .failed(Self.startProblem(error))
        } catch {
            if !stage.isOver { stage = .failed(LiveSession.describe(error)) }
        }
    }

    func end() async {
        settleEverything()
        await driver.end()
        if !stage.isOver { stage = .ended("You ended it.") }
    }

    /// Answers every control and sheet still waiting, so no tool call hangs.
    private func settleEverything() {
        for (_, continuation) in waiting { continuation.resume(returning: .dismissed) }
        waiting.removeAll()
        inputs.removeAll()
        composeWaiting?.resume(returning: .cancelled)
        composeWaiting = nil
        composing = nil
    }

    private func phaseChanged(_ phase: LiveSession.Phase) {
        switch phase {
        case .idle: break
        case .starting: arrive("Calling Mira", briefly: "Calling Mira")
        case .waiting(let seconds): arrive("Every seat is taken. Trying again in \(seconds) s", briefly: "Waiting for a seat")
        case .preparing: arrive("Mira is getting ready", briefly: "Getting ready")
        case .joining: arrive("Mira is coming in", briefly: "Coming in")
        case .live:
            arriving = nil
            startedAt = startedAt ?? .now
            withAnimation(Motion.settle) { stage = .live }
        case .ended(let reason, let message):
            settleEverything()
            arriving = nil
            withAnimation(Motion.settle) {
                working = false
                personaLevel = 0
                stage = Self.ending(reason, message)
            }
        }
    }

    /// She's on her way: the stage's words, and the few her live window has room for.
    private func arrive(_ words: String, briefly: String) {
        stage = .connecting(words)
        arriving = briefly
    }

    // MARK: The conversation

    private func lineChanged(_ line: LiveSession.Line) {
        let mapped = Line(id: line.id, fromPersona: line.role == .persona, text: line.text, isFinal: line.isFinal)
        if let index = lines.firstIndex(where: { $0.id == line.id }) {
            lines[index] = mapped
        } else {
            // She has started her answer: she comes back to full size to give it.
            if mapped.fromPersona, holding { withAnimation(Motion.reshape) { release() } }
            lines.append(mapped)
        }
        if lines.count > 40 { lines.removeFirst(lines.count - 40) }
        if line.isFinal { Log.line("\(mapped.fromPersona ? "persona" : "you"): \(mapped.text)") }
        #if DEBUG
        // What the microphone is picking up, before it settles: ambient talk shows here first.
        if line.role == .user, !line.isFinal, Date.now.timeIntervalSince(lastHeard) > 1.5 {
            lastHeard = .now
            Log.line("hearing: \(mapped.text.suffix(160))")
        }
        #endif
        // Words said while a control waits answer it: the call's result carries them as answered_aloud.
        if line.role == .user, line.isFinal, let request = inputs.first, let words = Self.answerWords(line.text) {
            settle(request, with: .spoken(words), caption: false)
        }
    }

    /// The person's typed words. They aren't echoed back, so they are shown here.
    func type(_ text: String) {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty, !stage.isOver else { return }
        ownLines += 1
        lines.append(Line(id: -ownLines, fromPersona: false, text: words, isFinal: true))
        Log.line("typed: \(words)")
        if let request = inputs.first {
            settle(request, with: .spoken(words), caption: false)
        } else {
            driver.typed(words)
        }
    }

    /// Words from outside the app, such as a link's: they wait in the composer as
    /// a draft, and never replace what the person has typed there.
    func offer(_ words: String) {
        guard draft.isEmpty, !stage.isOver else { return }
        draft = words
    }

    /// The composer's Send: the draft goes to her as the person's typed words.
    func sendDraft() {
        let words = draft
        draft = ""
        type(words)
    }

    /// Filler doesn't answer a control; anything else does, and she decides what it means.
    static func answerWords(_ text: String) -> String? {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        let filler: Set<String> = ["", "um", "uh", "hmm", "mm", "erm", "uh huh", "mhm"]
        return filler.contains(words.lowercased()) ? nil : text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: Controls (ToolSurface)

    func ask(_ request: InputRequest) async -> InputAnswer {
        guard !stage.isOver else { return .dismissed }
        // She hears that it's there, so she points to it rather than reading it out.
        driver.note(Self.onScreen(request), revise: false)
        // What she made of the picture takes its place.
        withAnimation(Motion.settle) { reading = nil }
        Log.line("ask \(request.kind.rawValue): \(request.title)")
        #if DEBUG
        if let delay = LaunchOptions.current.autoAnswer {
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(delay))
                self?.answer(request, with: request.sampleAnswer)
            }
        }
        #endif
        return await withCheckedContinuation { continuation in
            waiting[request.id] = continuation
            withAnimation(Motion.rise) { inputs.append(request) }
        }
    }

    /// What she hears when a control goes up on their phone.
    private static func onScreen(_ request: InputRequest) -> String {
        if let draft = request.outgoing {
            return "On their phone now: \(draft.spoken), ready to edit. Nothing goes out until they press \(draft.action). Point to it in a few words, like \"It's on your phone, press \(draft.action) when it looks right.\" It's waiting on them, not on you: never say you're still working on it. They can press it, change it, or tell you what to change."
        }
        guard let recipe = request.recipe else {
            return "On their phone now: a \(request.kind.rawValue.replacingOccurrences(of: "_", with: " ")) control asking \"\(request.title)\". They can tap it or answer you aloud."
        }
        let timer = recipe.timedStep.map { " Step \($0.index + 1)'s \(Recipe.amount($0.minutes))-minute timer is one tap away." } ?? ""
        return "On their phone now: the recipe for \(recipe.title), laid out to use, with servings they can change and a button that adds the ingredients to Groceries.\(timer) Point to it in a few words; they can tap it or tell you what to change."
    }

    /// Adds `items` to their Reminders list `list`, as a sheet's button does, and tells her.
    func addToList(_ items: [String], list: String) async -> Bool {
        let call = ToolCall(callId: "app-\(UUID().uuidString.prefix(8))", name: ToolName.addReminder.rawValue,
                            arguments: ["list": .string(list), "items": .array(items.map(JSON.string))], delegationId: nil)
        let output = await toolbox.run(call, on: self)
        var reply: JSON?
        if case .text(let text) = output { reply = JSON.parse(text) }
        guard reply?["added"]?.int != nil else {
            // She tells them what stopped it, such as Reminders being off for her.
            let problem = reply?["error"]?["message"]?.string ?? "no reason given"
            driver.note("Adding the recipe's items to their \(list) list didn't work: \(problem)", revise: false)
            return false
        }
        driver.note("They added \(items.count) items to their \(list) list from the recipe on their phone.", revise: false)
        return true
    }

    /// Something they changed on a sheet, for her to know.
    func noteChange(_ text: String) {
        driver.note(text, revise: false)
    }

    /// The person answered a control on screen.
    func answer(_ request: InputRequest, with answer: InputAnswer) {
        settle(request, with: answer, caption: true)
    }

    /// An answer tapped in the Dynamic Island: an option of a short choice, or yes or no.
    func answer(fromIsland id: String, index: Int) {
        guard let request = inputs.first(where: { $0.id == id }) else { return }
        switch request.kind {
        case .choice where request.options.indices.contains(index):
            answer(request, with: .chose([request.options[index]]))
        case .confirm:
            answer(request, with: .confirmed(index == 1))
        default:
            break
        }
    }

    private func settle(_ request: InputRequest, with answer: InputAnswer, caption: Bool) {
        guard let continuation = waiting.removeValue(forKey: request.id) else { return }
        withAnimation(Motion.settle) {
            inputs.removeAll { $0.id == request.id }
            if answer != .dismissed { hold() }
            if caption, let words = answer.caption(for: request) {
                ownLines += 1
                lines.append(Line(id: -ownLines, fromPersona: false, text: words, isFinal: true, fromControl: true))
            }
        }
        if answer == .dismissed {
            driver.note("They closed the control asking \"\(request.title)\" without answering.", revise: false)
        } else if caption, let words = answer.caption(for: request) {
            driver.note("They answered \"\(request.title)\" on their phone: \(words). The task under way already has this answer: never hand it off again.", revise: false)
        }
        Log.line("answered \(request.kind.rawValue): \(answer.output(for: request).logLine)")
        continuation.resume(returning: answer)
    }

    /// Keeps the stage gathered for the next control, for a few seconds at most.
    private func hold() {
        holding = true
        releasing?.cancel()
        releasing = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled else { return }
            withAnimation(Motion.reshape) { self?.release() }
        }
    }

    private func release() {
        releasing?.cancel()
        releasing = nil
        holding = false
    }

    func show(_ receipt: Receipt) {
        withAnimation(Motion.rise) {
            receipts.append(receipt)
            if receipts.count > 3 { receipts.removeFirst(receipts.count - 3) }
        }
        retire(receipt)
    }

    func update(_ receipt: Receipt) {
        guard let index = receipts.firstIndex(where: { $0.id == receipt.id }) else { return }
        withAnimation(Motion.settle) { receipts[index] = receipt }
        retire(receipt)
    }

    func withdraw(_ id: Receipt.ID) {
        retiring.removeValue(forKey: id)?.cancel()
        withAnimation(Motion.settle) { receipts.removeAll { $0.id == id } }
    }

    func dismissReceipt(_ receipt: Receipt) {
        withdraw(receipt.id)
    }

    /// A running timer's card leaves the screen when its time is up; a paused one stays.
    private func retire(_ receipt: Receipt) {
        retiring.removeValue(forKey: receipt.id)?.cancel()
        guard receipt.style == .timer, let ends = receipt.ends else { return }
        retiring[receipt.id] = Task { [weak self] in
            try? await Task.sleep(for: .seconds(max(0, ends.timeIntervalSinceNow) + 1))
            guard !Task.isCancelled else { return }
            self?.withdraw(receipt.id)
        }
    }

    /// The person's own pause, resume or cancel on a timer's card: done as her tool
    /// does it, and she's told, so she doesn't do it again.
    func control(_ receipt: Receipt, _ action: Timers.Action) {
        guard let timer = receipt.timer else { return }
        Task {
            let call = ToolCall(callId: "card-" + UUID().uuidString, name: ToolName.timer.rawValue,
                                arguments: ["action": .string(action.rawValue), "timer_id": .string(timer.uuidString)], delegationId: nil)
            let output = await toolbox.run(call, on: self)
            if case .text(let text) = output, JSON.parse(text)?["error"] != nil { return }
            let done = switch action {
            case .pause: "paused"
            case .resume: "resumed"
            default: "cancelled"
            }
            driver.note("They \(done) the \(receipt.title) timer themselves, on their phone.", revise: false)
        }
    }

    func compose(_ draft: MessageDraft) async -> MessageOutcome {
        guard MessageAbility.canSend, !stage.isOver else { return .unavailable }
        return await withCheckedContinuation { continuation in
            composeWaiting?.resume(returning: .cancelled)
            composeWaiting = continuation
            composing = draft
        }
    }

    /// Messages closed its sheet.
    func composed(_ outcome: MessageOutcome) {
        composing = nil
        composeWaiting?.resume(returning: outcome)
        composeWaiting = nil
    }

    /// Her reply has finished. A photo or a file shared in the app leaves the screen
    /// once she has looked at it and answered, with no task of hers under way; a screenshot
    /// stays until what she makes of it takes its place.
    private func replied() {
        if let reading, reading.kind != .screenshot, sharedLooked, input == nil, !working {
            withAnimation(Motion.settle) { self.reading = nil }
        }
        #if DEBUG
        scheduleScript()
        #endif
    }

    #if DEBUG
    /// Lines typed to her one at a time in quiet moments, for a scripted live check (`-personaScript`).
    @ObservationIgnored var script: [String] = []
    @ObservationIgnored private var scripting: Task<Void, Never>?

    /// Types the next line once she has been quiet for three seconds: not speaking, working or asking.
    private func scheduleScript() {
        guard !script.isEmpty, stage == .live, scripting == nil else { return }
        scripting = Task { [weak self] in
            var quiet = 0
            while let self, !Task.isCancelled, self.stage == .live, quiet < 30 {
                try? await Task.sleep(for: .milliseconds(100))
                quiet = self.activity == .listening ? quiet + 1 : 0
            }
            guard let self, !Task.isCancelled, self.stage == .live, !self.script.isEmpty else { return }
            self.scripting = nil
            let next = self.script.removeFirst()
            if next == "@end" { await self.end() } else { self.type(next) }
        }
    }

    /// Sets up a still scene for a screenshot.
    func preview(stage: Stage? = nil, lines said: [(fromPersona: Bool, text: String)] = [], receipts: [Receipt] = [], level: Double = 0) {
        if let stage { self.stage = stage }
        lines = said.enumerated().map { Line(id: 1_000 + $0.offset, fromPersona: $0.element.fromPersona, text: $0.element.text, isFinal: true) }
        self.receipts = receipts
        personaLevel = level
    }
    #endif

    // MARK: Words for problems

    static func unreachable(_ base: URL?, _ error: URLError) -> String {
        let host = base?.host() ?? "127.0.0.1"
        if ["127.0.0.1", "localhost", "::1"].contains(host) {
            return "Mira's token server isn't running. Start it on your Mac with node apps/assistant/server.mjs, or try the demo in Settings."
        }
        return "Mira can't reach her token server at \(host). (\(error.localizedDescription))"
    }

    private static func startProblem(_ error: APIError) -> String {
        if error.status == 503 || error.code == "no_api_key" { return "The token server has no API key. Put NUANCE_API_KEY in apps/assistant/.env and restart it." }
        if error.status == 401 { return "The token server didn't recognise this app. Check the app secret in Settings." }
        if error.isCapacity { return "Mira is with someone else right now. Try again in a minute." }
        if error.code == "concurrency_limit" { return "Another conversation on this key is still open. Try again in a moment." }
        return error.detail ?? "Mira couldn't start (\(error.code ?? "\(error.status ?? 0)"))."
    }

    private static func ending(_ reason: String, _ message: String?) -> Stage {
        switch reason {
        case "close_requested": .ended("You ended it.")
        case "end_call": .ended("Mira said goodbye.")
        case "content": .failed("The session ended under the content policy.")
        case "connection_lost": .failed("The connection dropped.")
        case "stuck": .failed("Mira didn't arrive. Try again in a moment.")
        case "refused": .failed("The session was refused: \(message ?? "no reason given").")
        case "start_failed": .failed(message ?? "Mira couldn't start.")
        case "max_duration", "expired", "timeout": .ended("The conversation reached its time limit.")
        default: .ended("The conversation ended (\(reason.replacingOccurrences(of: "_", with: " "))).")
        }
    }
}

extension ToolOutput {
    /// A short line for the console: never a picture.
    var logLine: String {
        switch self {
        case .text(let text): String(text.prefix(400))
        case .parts(let text, let images): "\(text.prefix(120)) + \(images.count) image(s)"
        }
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
