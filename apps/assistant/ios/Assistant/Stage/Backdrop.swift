import SwiftUI

/// The light room the island grows into: paper, a breath cooler at the bottom.
/// Black belongs to her, so it reads as the Dynamic Island wherever it appears.
struct Backdrop: View {
    var body: some View {
        LinearGradient(colors: [Palette.room, Palette.roomLow], startPoint: .top, endPoint: .bottom)
            .ignoresSafeArea()
    }
}

/// Her light, low under the stage: it swells while she speaks and while the
/// person does, in the colour of whose voice it is.
struct VoiceGlow: View {
    let conversation: Conversation
    let stage: CGRect
    let emergence: CGFloat

    var body: some View {
        let voice = min(1, max(conversation.personaLevel * 2.2, conversation.userLevel * 1.8))
        Ellipse()
            .fill(Palette.light(conversation.activity))
            .frame(width: stage.width * 0.8, height: 70)
            .blur(radius: 34)
            .opacity(Double(IslandMorph.smoothstep(0.85, 1, emergence)) * (0.12 + 0.5 * voice))
            .position(x: stage.midX, y: stage.maxY - 6)
            .animation(.easeOut(duration: 0.2), value: voice)
            .animation(.easeInOut(duration: 0.6), value: conversation.activity)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}
