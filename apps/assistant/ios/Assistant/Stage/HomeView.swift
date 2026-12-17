import SwiftUI

/// Mira at rest: in the Dynamic Island, where she lives, with her face in a
/// square to call her up, and the ways to call her from anywhere on the phone.
struct HomeView: View {
    @Environment(AppModel.self) private var app
    let layout: StageLayout

    var body: some View {
        ZStack(alignment: .top) {
            RestingIsland(island: layout.island)
                .ignoresSafeArea()
            VStack(spacing: 0) {
                VStack(spacing: 10) {
                    Text("Mira")
                        .font(Face.words(60))
                        .foregroundStyle(Palette.ink)
                    Text("Your phone\u{2019}s assistant, one press away.")
                        .font(Face.ui(17))
                        .foregroundStyle(Palette.inkSecondary)
                }
                .padding(.top, 40)
                Spacer(minLength: 24)
                Portrait { app.summon(.icon) }
                Spacer(minLength: 24)
                Ways()
                    .padding(.horizontal, Spacing.margin - 8)
                Status { app.showSettings = true }
                    .padding(.top, 16)
                    .padding(.bottom, 4)
            }
        }
    }
}

/// Her compact place in the Dynamic Island, drawn around it: her face on one
/// side and a breathing dot on the other, as her Live Activity shows her.
struct RestingIsland: View {
    let island: CGRect

    var body: some View {
        let wide = CGRect(x: island.minX - 30, y: island.minY, width: island.width + 60, height: island.height)
        TimelineView(.animation(minimumInterval: 1 / 20)) { timeline in
            let breath = 0.5 + 0.5 * sin(timeline.date.timeIntervalSinceReferenceDate * 1.6)
            HStack {
                Image("PersonaStill")
                    .resizable()
                    .scaledToFill()
                    .frame(width: 25, height: 25)
                    .clipShape(.circle)
                Spacer()
                Circle()
                    .fill(Palette.speaking)
                    .frame(width: 8, height: 8)
                    .opacity(0.45 + 0.55 * breath)
                    .shadow(color: Palette.speaking.opacity(0.8 * breath), radius: 5)
            }
            .padding(.horizontal, 7)
            .frame(width: wide.width, height: wide.height)
            .background(Color.black, in: .capsule)
            .offset(x: wide.minX, y: wide.minY)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The big button: her face in a square, as on her stage, over a black pill
/// that says what it does.
struct Portrait: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 18) {
                Image("PersonaStill")
                    .resizable()
                    .scaledToFill()
                    .frame(width: 176, height: 176)
                    .clipShape(.rect(cornerRadius: 36, style: .continuous))
                    .cardShadow(1.3)
                HStack(spacing: 9) {
                    Image(systemName: "waveform")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(Palette.speaking)
                    Text("Talk to Mira")
                        .font(Face.ui(16, .semibold))
                        .foregroundStyle(.white)
                }
                .padding(.horizontal, 20)
                .frame(height: 48)
                .background(Color.black, in: .capsule)
            }
        }
        .buttonStyle(Pressable())
        .accessibilityLabel("Talk to Mira")
    }
}

/// The ways to call her up from anywhere.
struct Ways: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("CALL HER FROM ANYWHERE")
                .font(Face.label(10))
                .tracking(0.9)
                .foregroundStyle(Palette.inkTertiary)
            way("button.programmable", "Action button", "Settings \u{203A} Action Button \u{203A} Controls")
            way("waveform", "Siri", "Say \u{201C}Talk to Mira\u{201D}")
            way("switch.2", "Control Center", "Add the Talk to Mira control")
            way("iphone.gen3", "Side button", "Japan only \u{00B7} Settings \u{203A} Side Button")
        }
        .padding(Spacing.inset)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card, in: .rect(cornerRadius: 28, style: .continuous))
        .cardShadow(0.8)
    }

    private func way(_ symbol: String, _ title: String, _ how: String) -> some View {
        HStack(spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Palette.ink)
                .frame(width: 34, height: 34)
                .background(Palette.fill, in: .circle)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Face.ui(15, .semibold)).foregroundStyle(Palette.ink)
                Text(how).font(Face.ui(13)).foregroundStyle(Palette.inkSecondary)
            }
        }
    }
}

/// Live or the demo, and where her token server is; a tap opens Settings.
struct Status: View {
    @Environment(AppModel.self) private var app
    let settings: () -> Void

    var body: some View {
        Button(action: settings) {
            HStack(spacing: 8) {
                Circle()
                    .fill(app.mode == .live ? Color.green : Brand.amber)
                    .frame(width: 7, height: 7)
                Text(words)
                    .font(Face.ui(13, .medium))
                    .foregroundStyle(Palette.inkSecondary)
                Text("Settings")
                    .font(Face.ui(13, .semibold))
                    .foregroundStyle(Palette.ink)
                Image(systemName: "chevron.right")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(Palette.inkTertiary)
            }
            .padding(.vertical, 10)
            .padding(.horizontal, 16)
            .contentShape(.capsule)
        }
        .buttonStyle(Pressable())
    }

    private var words: String {
        switch app.mode {
        case .live: "Live \u{00B7} \(app.settings.server.host() ?? "token server")"
        case .demo: app.settings.mode == .demo ? "Demo" : "Demo \u{00B7} no token server"
        }
    }
}
