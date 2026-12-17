import LiveKit

/// What a conversation runs on: a live Nuance Live session, or the offline demo
/// that plays the same events from a script. The conversation sets the hooks
/// before `start` and never asks which one it has.
protocol ConversationDriver: AnyObject {
    var phase: LiveSession.Phase { get }
    var onPhase: (LiveSession.Phase) -> Void { get set }
    var onLine: (LiveSession.Line) -> Void { get set }
    /// Runs one of her tool calls; she keeps talking meanwhile.
    var onToolCall: (ToolCall) async -> ToolOutput { get set }
    /// How many tasks she has handed off are under way.
    var onTasks: (_ active: Int) -> Void { get set }
    var onVideo: (RemoteVideoTrack) -> Void { get set }
    var onSpeaking: (_ persona: Float, _ user: Float) -> Void { get set }
    var onReplyDone: () -> Void { get set }

    func start(opening: String?) async throws
    func end() async
    /// Quiet context for her: what just happened on the phone.
    func note(_ text: String, revise: Bool)
    /// The person's typed words, then her answer.
    func typed(_ text: String)
    func setMicrophoneMuted(_ muted: Bool)
}
