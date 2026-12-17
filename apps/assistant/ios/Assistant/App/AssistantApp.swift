import SwiftUI

@main
struct AssistantApp: App {
    @State private var app = Self.makeModel()
    @Environment(\.scenePhase) private var scenePhase
    @State private var wasAway = false

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .preferredColorScheme(.light)
                .task {
                    #if DEBUG
                    Task { await app.playShowcase() }
                    #endif
                    await app.checkServer()
                }
                .onChange(of: scenePhase) { _, phase in
                    Log.line("scene \(phase)")
                    switch phase {
                    case .background:
                        wasAway = true
                    case .active where wasAway:
                        // Back from her Live Activity or the Home Screen: she comes out of the island again.
                        wasAway = false
                        if app.conversation != nil { app.reveal() }
                        Task { await app.checkServer() }
                    case .active where app.conversation != nil && app.emergence == 0:
                        // Opened while she was in the island without having been away, as when
                        // the island couldn't hold her: she comes out.
                        app.reveal()
                    default:
                        break
                    }
                }
        }
    }

    private static func makeModel() -> AppModel {
        #if DEBUG
        if let scene = LaunchOptions.current.preview { return PreviewScenes.model(for: scene) }
        #endif
        return AppModel()
    }
}

/// Home, or a conversation over the dark room; the sheets and alerts the app shows.
struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        @Bindable var app = app
        GeometryReader { geo in
            let insets = geo.safeAreaInsets
            let screen = CGSize(width: geo.size.width + insets.leading + insets.trailing, height: geo.size.height + insets.top + insets.bottom)
            let layout = StageLayout(screen: screen, safeTop: insets.top)
            ZStack {
                Backdrop()
                if let conversation = app.conversation {
                    ConversationView(conversation: conversation, layout: layout)
                        .transition(.identity)
                } else {
                    HomeView(layout: layout)
                        .transition(.opacity.animation(.easeOut(duration: 0.35)))
                }
                #if DEBUG
                if LaunchOptions.current.preview == "window" { WindowPreview() }
                #endif
            }
        }
        // While she's out the top of the screen is hers, as the island's own expansions are.
        .statusBarHidden(app.conversation != nil)
        .sensoryFeedback(.impact(weight: .medium, intensity: 0.8), trigger: app.summons)
        .sheet(isPresented: $app.showSettings) {
            SettingsView()
        }
        .sheet(item: Binding(get: { app.conversation?.composing }, set: { if $0 == nil { app.conversation?.composed(.cancelled) } })) { draft in
            MessageComposer(draft: draft) { outcome in app.conversation?.composed(outcome) }
                .ignoresSafeArea()
        }
        .onOpenURL { app.open($0) }
        .alert("Use this token server?", isPresented: Binding(get: { app.offeredConnection != nil }, set: { if !$0 { app.offeredConnection = nil } }),
               presenting: app.offeredConnection) { connection in
            Button("Use it") { app.accept(connection) }
            Button("Cancel", role: .cancel) {}
        } message: { connection in
            Text("Mira will ask \(connection.host) for each conversation's session. Use only a server you run yourself.")
        }
        .alert("Couldn't share that", isPresented: Binding(get: { app.problem != nil }, set: { if !$0 { app.problem = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(app.problem ?? "")
        }
    }
}
