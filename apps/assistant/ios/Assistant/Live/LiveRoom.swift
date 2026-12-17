import AVFAudio
import Foundation
import LiveKit

/// What the room reports, from LiveKit's threads to the session.
nonisolated enum RoomSignal: @unchecked Sendable {
    case data(Data, topic: String)
    case video(RemoteVideoTrack)
    case audio(RemoteAudioTrack)
    /// Audio levels from 0 to 1 while each side speaks.
    case speaking(persona: Float, user: Float)
    case disconnected(String?)
}

/// LiveKit's delegate, turned into one ordered stream. Tracks and data from the
/// app server's own participant (an `attach-` identity) are not hers.
nonisolated final class RoomBridge: NSObject, RoomDelegate, @unchecked Sendable {
    let signals: AsyncStream<RoomSignal>
    private let continuation: AsyncStream<RoomSignal>.Continuation

    override init() {
        (signals, continuation) = AsyncStream.makeStream(of: RoomSignal.self, bufferingPolicy: .unbounded)
        super.init()
    }

    func finish() {
        continuation.finish()
    }

    private static func isAttach(_ participant: Participant?) -> Bool {
        guard let participant else { return false }
        return (participant.identity?.stringValue ?? "").hasPrefix("attach-") || participant.attributes["nuance.attach"] == "1"
    }

    func room(_ room: Room, participant: RemoteParticipant?, didReceiveData data: Data, forTopic topic: String, encryptionType: EncryptionType) {
        continuation.yield(.data(data, topic: topic))
    }

    func room(_ room: Room, participant: RemoteParticipant, didSubscribeTrack publication: RemoteTrackPublication) {
        guard !Self.isAttach(participant) else { return }
        if let track = publication.track as? RemoteVideoTrack {
            continuation.yield(.video(track))
        } else if let track = publication.track as? RemoteAudioTrack {
            // Silent until the session has started, so both jitter buffers warm up first.
            track.volume = 0
            continuation.yield(.audio(track))
        }
    }

    func room(_ room: Room, didUpdateSpeakingParticipants participants: [Participant]) {
        var persona: Float = 0
        var user: Float = 0
        for participant in participants {
            if participant is LocalParticipant {
                user = max(user, participant.audioLevel)
            } else if !Self.isAttach(participant) {
                persona = max(persona, participant.audioLevel)
            }
        }
        continuation.yield(.speaking(persona: persona, user: user))
    }

    func room(_ room: Room, didDisconnectWithError error: LiveKitError?) {
        continuation.yield(.disconnected(error?.localizedDescription))
    }
}

/// One LiveKit room for one conversation, with what iOS asks of a live call:
/// a fresh room for every attempt,
/// the microphone published for the whole call and muted rather than
/// unpublished, her voice silent until she's ready, and the microphone's
/// recording stopped for good when the room is left.
final class LiveRoom {
    private let bridge = RoomBridge()
    private let room: Room
    private var microphone: LocalTrackPublication?
    private var listening: Task<Void, Never>?
    private var personaAudio: RemoteAudioTrack?

    init() {
        // Her face stays whole: no adaptive stream pausing it in a small view.
        room = Room(delegate: bridge, roomOptions: RoomOptions(adaptiveStream: false, dynacast: false))
    }

    func join(url: String, token: String, onSignal: @escaping (RoomSignal) -> Void) async throws {
        let signals = bridge.signals
        listening = Task { [weak self] in
            for await signal in signals {
                if case .audio(let track) = signal { self?.personaAudio = track }
                onSignal(signal)
            }
        }
        AudioManager.shared.isSpeakerOutputPreferred = true
        try await room.connect(url: url, token: token)
        // Muting through the input mixer keeps iOS from chiming on every toggle.
        try? AudioManager.shared.set(microphoneMuteMode: .inputMixer)
        // The agent hears only a published microphone: published now, for the whole call.
        microphone = try await room.localParticipant.publish(audioTrack: await LocalAudioTrack.createTrack())
    }

    /// One reliable packet on `topic`.
    func publish(_ data: Data, topic: String) async throws {
        try await room.localParticipant.publish(data: data, options: DataPublishOptions(topic: topic, reliable: true))
    }

    /// An event too large for one packet, as a text stream on `topic`.
    func sendText(_ text: String, topic: String) async throws {
        _ = try await room.localParticipant.sendText(text, for: topic)
    }

    func setMicrophoneMuted(_ muted: Bool) async {
        guard let microphone else { return }
        if muted { try? await microphone.mute() } else { try? await microphone.unmute() }
    }

    /// Her voice's volume. Set off the main actor: each write waits on WebRTC's thread.
    func setPersonaVolume(_ volume: Double) {
        guard let track = personaAudio else { return }
        Task.detached { track.volume = volume }
    }

    func leave() async {
        await room.disconnect()
        listening?.cancel()
        bridge.finish()
        await Task.detached { try? AudioManager.shared.stopLocalRecording() }.value
    }
}
