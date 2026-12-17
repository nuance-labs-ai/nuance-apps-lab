import Foundation
import LiveKit

/// One Nuance Live conversation, following the API's contract
/// (https://docs.nuancelabs.ai, "Connect"): mint a session token, create the
/// conversation, follow its events until the room is ready, join with the
/// microphone, and exchange events on the room's data topic for the interface.
///
/// It retries a start the API turns away for capacity, keeps one events
/// request open for the whole conversation (which keeps it alive), joins
/// `message.part` pieces, answers clock pings, runs the tool round trip, holds
/// what is sent until the session has started, and hangs up cleanly.
final class LiveSession: ConversationDriver {
    enum Phase: Equatable {
        case idle
        case starting
        /// Capacity is short: the start is tried again in this many seconds.
        case waiting(seconds: Int)
        case preparing
        case joining
        case live
        case ended(reason: String, message: String?)
    }

    struct Line: Identifiable, Equatable {
        enum Role { case user, persona }
        let id: Int
        let role: Role
        var text: String
        var isFinal: Bool
    }

    // What the owner hears about. Set before `start`.
    var onPhase: (Phase) -> Void = { _ in }
    var onLine: (Line) -> Void = { _ in }
    /// Runs one of her tool calls. It may take as long as it needs; she keeps talking meanwhile.
    var onToolCall: (ToolCall) async -> ToolOutput = { _ in .failure("This app can't run that.") }
    /// A task she handed off started or ended; `active` is how many are under way.
    var onTasks: (_ active: Int) -> Void = { _ in }
    var onVideo: (RemoteVideoTrack) -> Void = { _ in }
    var onSpeaking: (_ persona: Float, _ user: Float) -> Void = { _, _ in }
    /// She has finished saying something (her audio for that reply is done).
    var onReplyDone: () -> Void = {}

    private let server: TokenServer
    private let endUserId: String
    private let timezone: String
    /// Her voice stays at volume 0: for test runs on a Mac's speakers.
    private let silent: Bool

    private(set) var phase: Phase = .idle
    private var api: ConversationAPI?
    private var mintedAt: Date?
    /// The data topic, named after the interface the session was minted on.
    private var topic = Wire.topic
    private var topicsSeen: Set<String> = []
    private var eventTypesSeen: Set<String> = []
    private(set) var conversationID: String?
    private var room: LiveRoom?
    /// The recording `startMicrophone()` began before any room: true once it's on.
    private var recording: Task<Bool, Never>?
    private var live = false
    private var ended = false

    private var admission: CheckedContinuation<(url: String, token: String), Error>?
    private var following: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var openingTask: Task<Void, Never>?
    private var closing: CheckedContinuation<Void, Never>?

    private var opening: String?
    /// Someone has spoken or a task started: stop asking her to open.
    private var moving = false
    private var held: [JSON] = []
    private var outbox: [JSON] = []
    private var sending = false
    private var parts = PartJoiner()
    private var steps = StepBook()
    private var tasks: Set<String> = []
    private var sentCreates = 0

    private var lineCount = 0
    private var userLine: Line?
    private var lastUserLine: Line?
    private var personaLine: Line?
    private var userLineByEvent: [String: Line] = [:]

    /// A token starts a conversation within 60 seconds; past this age, mint a fresh one.
    private static let tokenFresh: TimeInterval = 50
    /// How long a start keeps retrying while capacity is short.
    private static let startBudget: TimeInterval = 45
    /// She never speaks first on her own: the opening is asked for, and asked again if nothing came.
    private static let openingRetry: Duration = .seconds(5)
    private static let openingTries = 3

    init(server: TokenServer, endUserId: String, timezone: String = TimeZone.current.identifier, silent: Bool = false) {
        self.server = server
        self.endUserId = endUserId
        self.timezone = timezone
        self.silent = silent
    }

    // MARK: Starting

    /// Starts the microphone at once, before the session is minted or the room is
    /// joined. Called up from the background, iOS lets an app start recording only
    /// while the intent that called it is still running, and the room publishes the
    /// microphone seconds later. It uses the published track's own processing, so
    /// publishing reuses this recording instead of restarting the audio engine.
    /// Starting takes most of a second on WebRTC's worker, so it runs off the main
    /// actor; the task it returns finishes once the microphone is on, or has failed.
    @discardableResult
    func startMicrophone() -> Task<Bool, Never> {
        let processing = Self.trackProcessing
        let started = Task.detached {
            AudioManager.shared.isSpeakerOutputPreferred = true
            do {
                try AudioManager.shared.startLocalRecording(audioProcessingOptions: processing)
                Log.line("microphone on")
                return true
            } catch {
                let problem = await Self.describe(error)
                Log.line("microphone didn't start early: \(problem)")
                return false
            }
        }
        recording = started
        return started
    }

    /// The processing `LocalAudioTrack.createTrack()` records with: the default
    /// capture options' echo cancellation, gain and noise settings.
    private static var trackProcessing: AudioProcessingOptions {
        let capture = AudioCaptureOptions()
        return AudioProcessingOptions(
            echoCancellation: capture.echoCancellation,
            autoGainControl: capture.autoGainControl,
            noiseSuppression: capture.noiseSuppression,
            highpassFilter: capture.highpassFilter,
            echoCancellationMode: capture.echoCancellationMode,
            autoGainControlMode: capture.autoGainControlMode,
            noiseSuppressionMode: capture.noiseSuppressionMode,
            highpassFilterMode: capture.highpassFilterMode
        )
    }

    /// Starts the conversation; `opening` is a note for her first turn. Returns
    /// once the room is joined, and throws when the start fails. A call to
    /// `end()` while it starts makes it return quietly.
    func start(opening: String?) async throws {
        guard phase == .idle else { return }
        self.opening = opening
        set(.starting)
        do {
            try await create()
            if ended { return await abandon() }
            let admitted = try await admit()
            if ended { return }
            set(.joining)
            try await join(url: admitted.url, token: admitted.token)
            guard !ended else { return }
            watch()
        } catch {
            if ended, case .ended(let reason, _) = phase, reason == "close_requested" { return }
            finish("start_failed", message: Self.describe(error))
            throw error
        }
    }

    private func mint() async throws {
        let asked = Date.now
        let minted = try await server.mint(endUserId: endUserId, timezone: timezone)
        api = ConversationAPI(host: minted.host, token: minted.token)
        topic = minted.interface
        mintedAt = .now
        Log.line("minted in \(Self.elapsed(since: asked))")
    }

    /// Milliseconds since `date`, for the start's timing lines.
    private static func elapsed(since date: Date) -> String {
        "\(Int((Date.now.timeIntervalSince(date) * 1000).rounded())) ms"
    }

    /// `POST /conversation`, retried while capacity is short; mints again when the token gets old.
    private func create() async throws {
        let deadline = Date.now.addingTimeInterval(Self.startBudget)
        while true {
            if api == nil || Date.now.timeIntervalSince(mintedAt ?? .distantPast) > Self.tokenFresh { try await mint() }
            guard let api else { return }
            do {
                let asked = Date.now
                conversationID = try await api.create(timezone: timezone)
                Log.line("conversation \(conversationID ?? "?") created in \(Self.elapsed(since: asked))")
                return
            } catch let error as APIError where error.isCapacity {
                let wait = error.retryAfter ?? 3
                Log.line("no room on the runtime yet: trying again in \(Int(wait.rounded(.up))) s")
                guard !ended, Date.now.addingTimeInterval(wait) < deadline else { throw error }
                set(.waiting(seconds: Int(wait.rounded(.up))))
                try await Task.sleep(for: .seconds(wait))
                if ended { throw error }
                set(.starting)
            }
        }
    }

    /// Follows the conversation's events from creation to its end, and resolves at `admitted`.
    private func admit() async throws -> (url: String, token: String) {
        try await withCheckedThrowingContinuation { continuation in
            admission = continuation
            following = Task { await self.follow() }
        }
    }

    private func resolveAdmission(_ result: Result<(url: String, token: String), Error>) {
        guard let admission else { return }
        self.admission = nil
        admission.resume(with: result)
    }

    private func follow() async {
        guard let api, let id = conversationID else { return }
        let began = Date.now
        var after = 0
        var failures = 0
        while !ended, !Task.isCancelled {
            let events: [JSON]
            do {
                events = try await api.events(id, after: after)
                failures = 0
            } catch {
                if ended || Task.isCancelled { break }
                failures += 1
                // Before the room is ready, six failed requests in a row give up the start.
                if admission != nil, failures >= 6 { return resolveAdmission(.failure(error)) }
                try? await Task.sleep(for: .seconds(min(2.0 * Double(failures), 10)))
                continue
            }
            for event in events {
                if let eventID = event["id"]?.int { after = eventID }
                switch event["type"]?.string {
                case "preparing":
                    if admission != nil {
                        Log.line("preparing after \(Self.elapsed(since: began))")
                        set(.preparing)
                    }
                case "admitted":
                    // The API repeats the admission until the room is joined: it's logged once.
                    if admission != nil, let url = event["livekit_url"]?.string, let token = event["token"]?.string {
                        Log.line("admitted after \(Self.elapsed(since: began))")
                        resolveAdmission(.success((url, token)))
                    }
                case "ended":
                    let reason = event["reason"]?.string ?? "ended"
                    resolveAdmission(.failure(APIError(status: nil, code: reason, detail: "The conversation ended before it began (\(reason)).", retryAfter: nil)))
                    return finish(reason)
                default:
                    break
                }
            }
        }
        resolveAdmission(.failure(CancellationError()))
    }

    private func join(url: String, token: String) async throws {
        // The room's microphone takes over the early recording once it's on.
        _ = await recording?.value
        let room = LiveRoom()
        self.room = room
        let asked = Date.now
        try await room.join(url: url, token: token) { [weak self] signal in self?.handle(signal) }
        Log.line("joined the room in \(Self.elapsed(since: asked))")
    }

    /// `session.started` comes within about 30 seconds of joining, or the session is stuck.
    private func watch() {
        watchdog = Task { [weak self] in
            try? await Task.sleep(for: .seconds(30))
            guard let self, !Task.isCancelled, !self.live, !self.ended else { return }
            self.finish("stuck", message: "Mira didn't arrive in the room.")
        }
    }

    // MARK: The room

    private func handle(_ signal: RoomSignal) {
        switch signal {
        case .data(let data, let topic):
            if topic == Wire.clockTopic { return answerClock(data) }
            if topicsSeen.insert(topic).inserted { Log.line("first packet on \(topic)") }
            guard topic == self.topic, let event = JSON.parse(data) else { return }
            if event["type"]?.string == "message.part" {
                if let whole = parts.add(event) { receive(whole) }
                return
            }
            // Any other packet between parts drops the event being joined.
            parts.reset()
            receive(event)
        case .video(let track):
            onVideo(track)
        case .audio:
            if live, !silent { room?.setPersonaVolume(1) }
        case .speaking(let persona, let user):
            onSpeaking(persona, user)
        case .disconnected(let reason):
            Log.line("room disconnected: \(reason ?? "no reason")")
            finish(live ? "connection_lost" : "start_failed", message: reason)
        }
    }

    private func answerClock(_ data: Data) {
        let received = Date.now.timeIntervalSince1970
        guard let ping = JSON.parse(data), let pong = Wire.pong(ping, received: received, sent: Date.now.timeIntervalSince1970) else { return }
        let room = room
        Task { try? await room?.publish(pong.data, topic: Wire.clockTopic) }
    }

    private func receive(_ event: JSON) {
        guard !ended, let type = event["type"]?.string else { return }
        if !live {
            // An error instead of `session.started` means the session was refused at the start.
            if type == "error" { return finish("refused", message: event["error"]?["message"]?.string) }
            goLive()
        }
        switch type {
        case "session.started":
            // Which of her own tools the runtime settled on, such as web search.
            Log.line("her own tools: \(event["session"]?["runtime_tools"]?.text ?? "not echoed")")
        case "session.input_transcript.delta":
            moving = true
            if userLine == nil { userLine = newLine(.user) }
            userLine?.text += event["delta"]?.string ?? ""
            if let userLine { onLine(userLine) }
        case "session.input_transcript.done":
            // The turn as her reply understood it; a later one may replace an earlier one.
            var line = event["replaces_event_id"]?.string.flatMap { userLineByEvent[$0] } ?? userLine ?? lastUserLine ?? newLine(.user)
            line.text = event["transcript"]?.string ?? line.text
            line.isFinal = true
            if let eventID = event["event_id"]?.string { userLineByEvent[eventID] = line }
            if line.id == userLine?.id { userLine = nil }
            lastUserLine = nil
            onLine(line)
        case "session.output_transcript.delta":
            moving = true
            if var finished = userLine {
                // Her reply has begun, so their turn is over; its settled words follow in `.done`.
                finished.isFinal = true
                lastUserLine = finished
                onLine(finished)
                userLine = nil
            }
            if personaLine == nil { personaLine = newLine(.persona) }
            personaLine?.text += event["delta"]?.string ?? ""
            if let personaLine { onLine(personaLine) }
        case "session.output_audio.done":
            if var line = personaLine {
                line.isFinal = true
                onLine(line)
            }
            personaLine = nil
            onReplyDone()
        case "session.delegation.created":
            moving = true
            if let id = event["delegation"]?["id"]?.string {
                tasks.insert(id)
                onTasks(tasks.count)
            }
        case "response.event":
            backend(event["delegation_id"]?.string, event["event"] ?? .null)
        case "session.closed":
            Log.line("session closed: \(event["reason"]?.string ?? "?") \(event["message"]?.string ?? "")")
            finish(event["reason"]?.string ?? "closed", message: event["message"]?.string)
        case "error":
            let code = event["error"]?["code"]?.string ?? "error"
            Log.line("error \(code): \(event["error"]?["message"]?.string ?? "")")
            // A hand-back that landed before its results did: ask once more, shortly.
            if code == "function_call_outputs_required", sentCreates < 3 {
                sentCreates += 1
                Task {
                    try? await Task.sleep(for: .milliseconds(600))
                    self.enqueue(Wire.respond())
                }
            }
        default:
            if eventTypesSeen.insert(type).inserted { Log.line("event \(type)") }
        }
    }

    private func newLine(_ role: Line.Role) -> Line {
        lineCount += 1
        return Line(id: lineCount, role: role, text: "", isFinal: false)
    }

    private func goLive() {
        live = true
        watchdog?.cancel()
        set(.live)
        if !silent { room?.setPersonaVolume(1) }
        let queued = held
        held = []
        for event in queued { enqueue(event) }
        if let opening { askToOpen(opening) }
    }

    private func askToOpen(_ instructions: String) {
        openingTask = Task { [weak self] in
            for _ in 0..<Self.openingTries {
                guard let self, !self.moving, !self.ended else { return }
                self.enqueue(Wire.respond(instructions))
                try? await Task.sleep(for: Self.openingRetry)
            }
        }
    }

    // MARK: Her handed-off tasks

    /// A task's steps arrive as nested events: calls as `response.output_item.done`
    /// items, the step's end as `response.completed`, the answer as a message.
    private func backend(_ delegation: String?, _ inner: JSON) {
        switch inner["type"]?.string {
        case "response.created":
            steps.started(delegation)
        case "response.output_item.done":
            let item = inner["item"] ?? .null
            if item["type"]?.string == "function_call" {
                let call = ToolCall.from(item: item, delegationId: delegation)
                steps.called(call)
                Log.line("tool \(call.name) \(call.arguments?.text.prefix(300) ?? "(arguments not JSON)")")
                Task {
                    let output = call.arguments == nil ? ToolOutput.failure("The arguments weren't valid JSON.") : await onToolCall(call)
                    if let answers = steps.finished(call, with: output) { answer(answers) }
                }
            } else if item["type"]?.string == "message" {
                let phase = item["phase"]?.string
                if phase == "final_answer" { taskEnded(delegation) } else { Log.line("backend message, phase \(phase ?? "none")") }
            }
        case "response.completed":
            if let answers = steps.completed(delegation) {
                answer(answers)
            } else if steps.calledNothing(delegation) {
                // A step that called nothing was the answer, however its message was marked.
                taskEnded(delegation)
            }
        case "response.failed":
            Log.line("task failed: \(inner["response"]?["error"]?["code"]?.string ?? "?")")
            steps.failed(delegation)
            taskEnded(delegation)
        default:
            break
        }
    }

    private func taskEnded(_ delegation: String?) {
        guard let delegation, tasks.remove(delegation) != nil else { return }
        onTasks(tasks.count)
    }

    private func answer(_ answers: [StepBook.Answer]) {
        for answer in answers { enqueue(Wire.functionOutput(answer.call, answer.output)) }
        sentCreates = 0
        enqueue(Wire.respond())
    }

    // MARK: Sending

    /// Sends one event; held until the session has started.
    func send(_ event: JSON) {
        guard !ended else { return }
        if live { enqueue(event) } else { held.append(event) }
    }

    /// Quiet context: what just happened in the app.
    func note(_ text: String, revise: Bool = false) { send(Wire.note(text, revise: revise)) }

    /// Asks her to speak now, with a note for that reply only.
    func ask(_ instructions: String? = nil) { send(Wire.respond(instructions)) }

    /// The person's typed words, then her answer.
    func typed(_ text: String) {
        send(Wire.typed(text))
        send(Wire.respond())
    }

    func setMicrophoneMuted(_ muted: Bool) {
        let room = room
        Task { await room?.setMicrophoneMuted(muted) }
    }

    /// Events go one at a time, in order: a large one as a text stream, the rest as packets.
    private func enqueue(_ event: JSON) {
        outbox.append(event)
        guard !sending else { return }
        sending = true
        Task {
            while !outbox.isEmpty, let room {
                let next = outbox.removeFirst()
                let data = next.data
                do {
                    if data.count <= Wire.packetBytes {
                        try await room.publish(data, topic: topic)
                    } else {
                        try await room.sendText(String(decoding: data, as: UTF8.self), topic: topic)
                        Log.line("sent \(data.count / 1024) KB as a text stream")
                    }
                } catch {
                    Log.line("send failed: \(error.localizedDescription)")
                }
            }
            sending = false
        }
    }

    // MARK: Ending

    /// Hangs up: asks the session to close, waits up to 3 seconds for `session.closed`, and leaves.
    func end() async {
        guard !ended else { return }
        if live {
            enqueue(Wire.close)
            await withCheckedContinuation { continuation in
                closing = continuation
                Task {
                    try? await Task.sleep(for: .seconds(3))
                    self.closing?.resume()
                    self.closing = nil
                }
            }
        }
        finish("close_requested")
    }

    private func abandon() async {
        guard let api, let id = conversationID else { return }
        await api.abandon(id)
    }

    private func finish(_ reason: String, message: String? = nil) {
        guard !ended else { return }
        ended = true
        watchdog?.cancel()
        openingTask?.cancel()
        following?.cancel()
        if !live { Task { await abandon() } }
        live = false
        let room = room
        Task { await room?.leave() }
        // A microphone started before any room has no room to stop it.
        if room == nil, let recording {
            Task.detached { if await recording.value { try? AudioManager.shared.stopLocalRecording() } }
        }
        resolveAdmission(.failure(APIError(status: nil, code: reason, detail: message, retryAfter: nil)))
        closing?.resume()
        closing = nil
        tasks.removeAll()
        Log.line("ended: \(reason)\(message.map { " (\($0))" } ?? "")")
        set(.ended(reason: reason, message: message))
    }

    private func set(_ next: Phase) {
        phase = next
        onPhase(next)
    }

    static func describe(_ error: Error) -> String {
        if let error = error as? APIError { return error.detail ?? error.code ?? "The start was refused (\(error.status ?? 0))." }
        return error.localizedDescription
    }
}
