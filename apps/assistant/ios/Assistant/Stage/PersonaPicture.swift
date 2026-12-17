import AVFoundation
import LiveKit
import SwiftUI

/// Mira's picture: her live video once its first frame is drawn, her idle loop
/// in the demo, and her still in the same place until then, so she never pops in.
struct PersonaPicture: View {
    let conversation: Conversation
    @State private var rendering = false

    private var live: Bool { conversation.stage == .live }

    /// Whether moving pictures cover her still: the demo's loop while live, or her first drawn frame.
    private var moving: Bool {
        conversation.mode == .demo ? live : rendering && conversation.personaVideo != nil
    }

    var body: some View {
        ZStack {
            Color(white: 0.42)
            Image("PersonaStill")
                .resizable()
                .interpolation(.high)
                .scaledToFill()
                .saturation(live ? 1 : 0.55)
                .opacity(moving ? 0 : 1)
            if conversation.mode == .demo {
                if live {
                    LoopingClip(resource: "persona-loop")
                        .transition(.opacity)
                }
            } else if let track = conversation.personaVideo {
                SwiftUIVideoView(track, layoutMode: .fill, mirrorMode: .off, isRendering: $rendering)
                    .opacity(rendering ? 1 : 0)
                    .accessibilityLabel("Mira")
            }
        }
        .clipped()
        .animation(.easeOut(duration: 0.6), value: rendering)
        .animation(.easeOut(duration: 0.6), value: live)
    }
}

/// A short muted clip played on a loop, filling its frame.
struct LoopingClip: UIViewRepresentable {
    let resource: String

    func makeUIView(context: Context) -> PlayerView {
        PlayerView(url: Bundle.main.url(forResource: resource, withExtension: "mp4"))
    }

    func updateUIView(_ view: PlayerView, context: Context) {}

    static func dismantleUIView(_ view: PlayerView, coordinator: ()) {
        view.stop()
    }

    final class PlayerView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        private let player = AVQueuePlayer()
        private var looper: AVPlayerLooper?

        init(url: URL?) {
            super.init(frame: .zero)
            backgroundColor = .clear
            guard let url else { return }
            looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url))
            player.isMuted = true
            player.preventsDisplaySleepDuringVideoPlayback = false
            if let layer = layer as? AVPlayerLayer {
                layer.player = player
                layer.videoGravity = .resizeAspectFill
            }
            player.play()
        }

        required init?(coder: NSCoder) { nil }

        func stop() {
            player.pause()
            looper?.disableLooping()
        }
    }
}
