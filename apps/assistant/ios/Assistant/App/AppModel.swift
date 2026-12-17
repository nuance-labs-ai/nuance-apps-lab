import Observation
import SwiftUI
import UIKit

/// The app: whether Mira is out of the Dynamic Island, the conversation she
/// is in, and what the person set. Intents, links and screens all come here.
@Observable
final class AppModel {
    /// The conversation since she was last called up; nil when she's resting.
    private(set) var conversation: Conversation?
    /// How far out of the Dynamic Island she is: 0 inside it, 1 out. Animated.
    var emergence: CGFloat = 0
    /// She's back in the real island and the app has stepped aside: nothing of her is drawn here.
    private(set) var tucked = false
    /// A press is floating her live window: for the moment iOS needs the app on screen,
    /// it shows her square alone, the window's start, and none of the call around it.
    private(set) var floatingOut = false
    /// Her latest frame for the island's portrait, in `IslandPortrait`'s folder.
    private(set) var portrait: String?
    /// Her live window over other apps, for a live conversation.
    private(set) var pip: PictureInPicture?
    var settings: Settings {
        didSet { if settings != oldValue { settings.save() } }
    }
    /// Whether the token server answered its health check with a key.
    private(set) var serverReady: Bool?
    var showSettings = false
    var offeredConnection: Connection?
    /// Something that couldn't be done, said in an alert: a file she can't read.
    var problem: String?
    /// Bumped each time she comes out, for the haptic and her light's flare.
    private(set) var summons = 0

    @ObservationIgnored let launch: LaunchOptions
    @ObservationIgnored private let activity = LiveActivityController()
    @ObservationIgnored private var following: Task<Void, Never>?
    @ObservationIgnored private var watchingVideo: Task<Void, Never>?
    @ObservationIgnored private var capture: PortraitCapture?
    @ObservationIgnored private var revealing: Task<Void, Never>?
    @ObservationIgnored private var floating: Task<Void, Never>?
    /// When a press last brought the app forward for her live window.
    @ObservationIgnored private var floatedAt: Date?
    /// The microphone starting for her live conversation: true once it's on.
    @ObservationIgnored private var recording: Task<Bool, Never>?
    @ObservationIgnored private var lastReveal: Date?
    /// Where she was last called up from. Called from anywhere but the app's own
    /// button, the person goes back to the Home Screen when she's done.
    @ObservationIgnored private var calledFrom: IntentHub.Source = .icon
    /// When this run last asked the token server whether it's up.
    @ObservationIgnored private var serverCheckedAt: Date?
    /// The next conversation is the demo, whatever the settings say: "Use the demo" after a failed start.
    @ObservationIgnored private var demoOnce = false
    /// Frames of her video taken for the island in this conversation, for the log.
    @ObservationIgnored private var portraitFrames = 0

    init(launch: LaunchOptions = .current, settings: Settings = .load()) {
        self.launch = launch
        var settings = settings
        // "Use the demo" once saved the demo for good, which left every press on it. Undone once.
        if !UserDefaults.standard.bool(forKey: Self.demoUndoneKey) {
            UserDefaults.standard.set(true, forKey: Self.demoUndoneKey)
            if settings.mode == .demo {
                settings.mode = .automatic
                settings.save()
                Log.line("the saved demo setting is back to automatic")
            }
        }
        if let server = launch.server { settings.server = server }
        self.settings = settings
        serverReady = UserDefaults.standard.object(forKey: Self.readyKey) as? Bool
        LiveActivityController.endAll()
        Log.line("the app started")
        IntentHub.shared.handler = { [weak self] request in self?.handle(request) }
        IntentHub.shared.visible = { [weak self] in
            guard let self else { return false }
            return self.activity.isRunning || UIApplication.shared.applicationState == .active
        }
        IntentHub.shared.settled = { [weak self] in _ = await self?.recording?.value }
        if launch.summon { summon(.link) }
        if let path = launch.picture {
            let url = path.hasPrefix("/") ? URL(filePath: path)
                : URL.documentsDirectory.appending(path: path)
            if let data = try? Data(contentsOf: url) { summon(.link, picture: data) } else { Log.line("no picture at \(url.path)") }
        }
        #if DEBUG
        if let path = launch.share { shareOnceLive(path) }
        #endif
    }

    #if DEBUG
    /// `-personaShare`: the file goes to her once she's live and has had a moment to say hello.
    private func shareOnceLive(_ path: String) {
        let url = path.hasPrefix("/") ? URL(filePath: path) : URL.documentsDirectory.appending(path: path)
        Task { [weak self] in
            for _ in 0..<240 {
                if self?.conversation?.stage == .live { break }
                try? await Task.sleep(for: .milliseconds(250))
            }
            try? await Task.sleep(for: .seconds(2.5))
            await self?.share(file: url)
        }
    }
    #endif

    /// The last health check's answer, the first guess on a cold start from the Action button.
    private static let readyKey = "serverReady"
    /// Set once the saved demo setting has been put back to automatic.
    private static let demoUndoneKey = "demoSettingUndone"

    /// Live or the demo, as this launch and the settings decide.
    var mode: Conversation.Mode {
        if launch.demo != nil || demoOnce { return .demo }
        return switch launch.mode ?? settings.mode {
        case .live: .live
        case .demo: .demo
        // Live unless this run has just found the server down: an answer saved by an
        // earlier run says nothing about now, as on a cold start from the Action button.
        case .automatic: serverDown ? .demo : .live
        }
    }

    /// The token server failed its health check in the last two minutes of this run.
    private var serverDown: Bool {
        guard serverReady == false, let checked = serverCheckedAt else { return false }
        return Date.now.timeIntervalSince(checked) < 120
    }

    // MARK: Calling her up

    func handle(_ request: IntentHub.Request) {
        switch request {
        case .summon(let source, let presence): summon(source, as: presence)
        case .end: Task { await dismiss() }
        case .answer(let question, let index): conversation?.answer(fromIsland: question, index: index)
        case .mute: conversation?.micMuted.toggle()
        case .ask(let words):
            Log.line("asked from the island: \(words)")
            if let conversation, !conversation.stage.isOver { Task { await Self.ask(words, of: conversation) } }
        case .request(let words):
            // A shortcut's request: she's called up if she isn't here, and asked once she's listening.
            Log.line("asked by a shortcut")
            summon(.shortcut)
            if let conversation, !conversation.stage.isOver { Task { await Self.ask(words, of: conversation) } }
        case .picture(let data, let presence):
            summon(.shortcut, as: presence, picture: data)
        }
    }

    /// Starts a conversation if none is under way, and she appears as `presence`
    /// says: her full screen; her live window over the Home Screen; or the
    /// Dynamic Island alone, with the app kept behind when it is behind.
    func summon(_ source: IntentHub.Source, as presence: Presence = .screen, picture pictureData: Data? = nil) {
        let picture = pictureData.flatMap(Shared.screenshot)
        // Not the state alone: an app launching to the front reports itself in the background at first.
        let intoIsland = presence == .island && UIApplication.shared.applicationState == .background
        Log.line("summoned by \(source.rawValue)\(intoIsland ? ", into the island" : presence == .window ? ", for her live window" : "")\(picture == nil ? "" : ", with a picture")")
        if let conversation, !conversation.stage.isOver {
            // Called again while she's already here: show her, don't start over.
            if intoIsland {
                if activity.isRunning {
                    activity.announce(islandState(conversation))
                } else {
                    activity.start(islandState(conversation), announce: true)
                }
            } else if presence == .window, pip != nil {
                float()
            } else {
                reveal()
            }
            // A new picture mid-conversation: she's told, and looks at it once she's listening.
            if let picture { share(picture) }
            return
        }
        calledFrom = source
        begin(inIsland: intoIsland, picture: picture)
        if let conversation, let picture {
            showReading(picture, in: conversation)
            nudgeToLook(conversation)
        }
        guard !intoIsland else { return }
        // The demo has no live video for a window: her full screen instead.
        if presence == .window, pip != nil { float() } else { reveal() }
    }

    /// Her live window straight from a press: her square shows at once, the window
    /// takes her from it, and the app steps aside to the Home Screen. iOS starts a
    /// picture-in-picture window only from an app on screen, so the app shows for a
    /// moment; where the window can't start, the island holds her.
    private func float() {
        revealing?.cancel()
        floating?.cancel()
        let pressed = Date.now
        floatedAt = pressed
        var still = Transaction()
        still.disablesAnimations = true
        withTransaction(still) {
            emergence = 1
            tucked = false
            floatingOut = true
        }
        floating = Task { [weak self] in
            // A newer press that cancelled this one owns the flag now.
            defer { if !Task.isCancelled { self?.floatingOut = false } }
            let since = { Int(Date.now.timeIntervalSince(pressed) * 1000) }
            // Up to four seconds for the app to come on screen and the window to be possible.
            var wasActive = false
            for _ in 0..<200 {
                guard let self, !Task.isCancelled else { return }
                let active = UIApplication.shared.applicationState == .active
                if active, !wasActive {
                    Log.line("app active after \(since()) ms")
                    // On screen and recording, a window that still can't start is made again.
                    // A new one says whether it can a few milliseconds after it's made.
                    if self.pip?.isPossible == false {
                        _ = await self.recording?.value
                        self.pip?.renew()
                        try? await Task.sleep(for: .milliseconds(60))
                    }
                }
                wasActive = active
                if active, self.pip?.isPossible == true { break }
                try? await Task.sleep(for: .milliseconds(20))
            }
            guard let self, !Task.isCancelled else { return }
            if let pip = self.pip, pip.isPossible {
                Log.line("live window possible after \(since()) ms")
                pip.start()
                // The app goes as the window starts taking her from the square: one motion.
                for _ in 0..<30 where !pip.isActive {
                    try? await Task.sleep(for: .milliseconds(20))
                }
            } else {
                Log.line("live window not possible: the island holds her")
            }
            guard !Task.isCancelled, UIApplication.shared.applicationState == .active else { return }
            Log.line("app stepping aside after \(since()) ms")
            HomeScreen.show()
            // Her call around the square comes back only once the app is out of sight.
            try? await Task.sleep(for: .milliseconds(700))
        }
    }

    /// Plays her coming out of the island, from inside it: on a summon, and when
    /// the person comes back to the app from her Live Activity.
    func reveal() {
        // The app coming forward for her live window isn't the person coming back to her screen.
        if let floated = floatedAt, Date.now.timeIntervalSince(floated) < 3 { return }
        // A summon and the app coming forward can both ask within a moment: one reveal serves both.
        if let last = lastReveal, Date.now.timeIntervalSince(last) < 0.6 { return }
        lastReveal = .now
        revealing?.cancel()
        // Her live window gives her back to the stage.
        pip?.close()
        var still = Transaction()
        still.disablesAnimations = true
        withTransaction(still) {
            emergence = 0
            tucked = false
        }
        revealing = Task { [weak self] in
            // She comes out as the app arrives on screen, just after the system's own opening of it.
            for _ in 0..<40 where UIApplication.shared.applicationState != .active {
                try? await Task.sleep(for: .milliseconds(50))
            }
            try? await Task.sleep(for: .milliseconds(40))
            guard let self, !Task.isCancelled else { return }
            self.summons += 1
            withAnimation(Motion.emerge) { self.emergence = 1 }
            #if DEBUG
            if let fold = self.launch.fold {
                try? await Task.sleep(for: .seconds(fold))
                guard !Task.isCancelled else { return }
                // Its own task: collapsing cancels this reveal, and with it any wait inside.
                Task { await self.collapse() }
            }
            #endif
        }
    }

    /// She folds back into the Dynamic Island and carries on there, and the app
    /// steps aside to the Home Screen: her view closing as an expanded island does.
    func collapse() async {
        guard let conversation, !conversation.stage.isOver else { return await end() }
        revealing?.cancel()
        if !activity.isRunning {
            activity.start(islandState(conversation))
        }
        guard activity.isRunning else {
            // Without her Live Activity the island can't hold her: she stays out.
            withAnimation(Motion.emerge) { emergence = 1 }
            return
        }
        // With her video on screen, her square becomes her live window as the app steps aside.
        if let pip, pip.isPossible, UIApplication.shared.applicationState == .active {
            Log.line("into her live window")
            HomeScreen.show()
            return
        }
        withAnimation(Motion.retract) { emergence = 0 }
        // The system takes the app away as she lands in the island, with the spring's tail still settling.
        try? await Task.sleep(for: .milliseconds(340))
        guard self.conversation === conversation, UIApplication.shared.applicationState == .active else { return }
        Log.line("back into the island")
        tucked = true
        HomeScreen.show()
    }

    /// The End button: the conversation ends, and the person goes back to the
    /// Home Screen when she was called up from outside the app.
    func end() async {
        await dismiss(stepAside: calledFrom != .icon)
    }

    /// She goes back into the island, and the conversation ends. `stepAside`
    /// then hands the screen back, when the app is in front.
    func dismiss(stepAside: Bool = false) async {
        guard let conversation else { return }
        revealing?.cancel()
        withAnimation(Motion.retract) { emergence = 0 }
        try? await Task.sleep(for: .milliseconds(420))
        let leaving = stepAside && UIApplication.shared.applicationState == .active
        if leaving {
            tucked = true
            HomeScreen.show()
        }
        following?.cancel()
        watchingVideo?.cancel()
        capture?.follow(nil)
        capture = nil
        pip?.end()
        pip = nil
        await conversation.end()
        activity.end(conversation.personaCaption ?? "")
        IslandPortrait.clear()
        portrait = nil
        // The app's own home stays hidden while the system takes the app away.
        if leaving { try? await Task.sleep(for: .milliseconds(700)) }
        if self.conversation === conversation {
            self.conversation = nil
            tucked = false
        }
    }

    /// What the person gave her, on screen while she reads it, for half a minute at
    /// most when nothing she makes of it takes its place.
    private func showReading(_ shared: Shared, in conversation: Conversation) {
        withAnimation(Motion.settle) { conversation.reading = shared }
        Task { [weak conversation] in
            try? await Task.sleep(for: .seconds(30))
            guard let conversation, conversation.reading?.id == shared.id else { return }
            withAnimation(Motion.settle) { conversation.reading = nil }
        }
    }

    /// A picture or a file for her mid-conversation: on screen while she reads it,
    /// and handed over in the person's words once she's listening.
    func share(_ shared: Shared) {
        guard let conversation, !conversation.stage.isOver else { return }
        conversation.shared = shared
        showReading(shared, in: conversation)
        Log.line("shared a \(shared.kind.rawValue)\(shared.pages.map { " of \($0) pages" } ?? "")")
        Task { await Self.ask(shared.offer, of: conversation) }
    }

    /// A file the person picked, read off the main actor; one she can't read is said so.
    func share(file url: URL) async {
        let read = await Task.detached { () -> Result<Shared, Error> in
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            return Result { try Shared.file(at: url) }
        }.value
        switch read {
        case .success(let shared): share(shared)
        case .failure(let error):
            Log.line("couldn't share a file: \(error.localizedDescription)")
            problem = error.localizedDescription
        }
    }

    /// Her first turn asks her to look at the picture first, but she sometimes greets
    /// instead. When `look_at_picture` hasn't been called a few seconds after she arrives, the
    /// person's own request goes in, as the press meant it.
    private func nudgeToLook(_ conversation: Conversation) {
        Task { [weak conversation] in
            for _ in 0..<160 {
                guard let conversation, !conversation.stage.isOver else { return }
                if conversation.stage == .live { break }
                try? await Task.sleep(for: .milliseconds(250))
            }
            try? await Task.sleep(for: .seconds(4))
            guard let conversation, conversation.stage == .live, !conversation.sharedLooked, conversation.input == nil else { return }
            Log.line("she hasn't looked at the picture: asking her to")
            conversation.type("Have a look at this.")
        }
    }

    /// Her first turn when she's called up with a picture: she looks at it before anything else.
    private static let pictureOpening = "They called you up with a picture of what's in front of them on their phone. Say a few words, like \"Let me have a look.\", and hand the picture to your backend at once."

    private func begin(inIsland: Bool = false, picture: Shared? = nil) {
        following?.cancel()
        watchingVideo?.cancel()
        capture?.follow(nil)
        pip?.end()
        let conversation: Conversation
        var live: LiveSession?
        switch mode {
        case .demo:
            let opening = launch.demo.flatMap(DemoScenario.named)
            conversation = Conversation(mode: .demo, driver: DemoSession(opening: opening, pace: launch.pace), toolbox: DemoTools())
        case .live:
            let session = LiveSession(server: settings.tokenServer, endUserId: settings.endUserId)
            live = session
            conversation = Conversation(mode: .live, driver: session, toolbox: PhoneTools(), server: settings.server)
        }
        #if DEBUG
        conversation.script = launch.script
        #endif
        conversation.micMuted = launch.muted
        if let picture {
            conversation.shared = picture
            conversation.opening = Self.pictureOpening
        }
        self.conversation = conversation
        IslandPortrait.clear()
        portrait = nil
        portraitFrames = 0
        capture = PortraitCapture { [weak self] name in
            guard let self else { return }
            self.portraitFrames += 1
            if self.portraitFrames == 1 || self.portraitFrames.isMultiple(of: 20) {
                let behind = UIApplication.shared.applicationState == .background
                Log.line("island portrait: frame \(self.portraitFrames)\(behind ? ", app behind" : "")")
            }
            self.portrait = name
        }
        // Her live window over other apps needs her live video; the demo has none.
        pip = conversation.mode == .live ? PictureInPicture() : nil
        // Her still face fills the window until her video arrives, with the words of her arrival over it.
        if let still = UIImage(named: "PersonaStill")?.cgImage { pip?.renderer.show(still) }
        pip?.arriving(conversation.arriving)
        // The microphone first, while the press that called her runs: iOS refuses a
        // microphone started from the background once that press has finished, and
        // started after the island's opening it waited out the opening (7 s in the
        // simulator). It starts off the main actor, so the app comes forward
        // meanwhile; the press waits for it through `IntentHub.settled`.
        recording = live?.startMicrophone()
        // In the island she announces herself, as the island does for a call.
        activity.start(islandState(conversation), announce: inIsland)
        Task { await conversation.start() }
        follow(conversation)
    }

    /// Keeps her Live Activity in step with the conversation, and puts her away when it ends on its own.
    private func follow(_ conversation: Conversation) {
        following = Task { [weak self] in
            let states = Observations { [weak self] in
                (self?.islandState(conversation), conversation.stage)
            }
            for await (state, stage) in states {
                guard let self, !Task.isCancelled else { return }
                // A reply or a question opens the island when she's in it, so it's seen.
                if let state { self.activity.update(state, announce: UIApplication.shared.applicationState != .active) }
                // Her window keeps its last words until her video replaces them.
                if let words = conversation.arriving { self.pip?.arriving(words) }
                if case .ended = stage {
                    try? await Task.sleep(for: .seconds(1.6))
                    if self.conversation === conversation { await self.end() }
                    return
                }
            }
        }
        // Her video, once it arrives, feeds the island's portrait.
        watchingVideo = Task { [weak self] in
            for await _ in Observations({ conversation.personaVideo.map(ObjectIdentifier.init) }) {
                guard let self, !Task.isCancelled else { return }
                self.capture?.follow(conversation.personaVideo)
                self.pip?.follow(conversation.personaVideo)
            }
        }
    }

    /// What her Live Activity shows of the conversation now.
    private func islandState(_ conversation: Conversation) -> PersonaActivityAttributes.ContentState {
        .init(mode: Self.mode(conversation), line: Self.line(conversation), question: Self.question(conversation),
              portrait: portrait, muted: conversation.micMuted, connectedAt: conversation.startedAt,
              demo: conversation.mode == .demo)
    }

    private static func mode(_ conversation: Conversation) -> PersonaActivityAttributes.ContentState.Mode {
        switch conversation.activity {
        case .connecting: .connecting
        case .listening: .listening
        case .speaking: .speaking
        case .thinking: .thinking
        case .asking: .asking
        }
    }

    /// What the island shows of her question: up to three answers to tap, or none when only the app can take it.
    private static func question(_ conversation: Conversation) -> PersonaActivityAttributes.ContentState.Question? {
        guard let input = conversation.input else { return nil }
        let answers: [String] = switch input.kind {
        case .choice where input.options.count <= 3: input.options.map { String($0.label.prefix(22)) }
        case .confirm: ["Not now", input.action]
        default: []
        }
        return .init(id: input.id, title: input.title, answers: answers)
    }

    private static func line(_ conversation: Conversation) -> String {
        if let input = conversation.input { return input.title }
        switch conversation.stage {
        case .failed(let problem): return problem
        // While she's on her way, where she is: not "Listening" before she can hear.
        case .connecting(let status): return status
        default: return conversation.personaCaption ?? "Listening"
        }
    }

    /// After a failed start: the same request again, or the demo instead.
    /// "Use the demo" runs the demo this once and leaves the saved setting alone,
    /// so the next press tries her live again.
    func retry(demo: Bool) {
        demoOnce = demo
        conversation = nil
        summon(calledFrom)
        demoOnce = false
    }

    // MARK: Links and the token server

    /// A link on the app's scheme, which any app or web page can open: `talk` calls
    /// her up, and the words of `talk?ask=…` wait in the composer for the person's
    /// Send; `open` brings her out again; `end` sends her back; `connect` offers a
    /// token server.
    func open(_ url: URL) {
        switch IncomingLink(url) {
        case .talk(let draft):
            summon(.link)
            if let draft { conversation?.offer(draft) }
        case .open: if conversation != nil { reveal() }
        case .end: Task { await dismiss() }
        case .connect(let connection): offeredConnection = connection
        case .shortcut: ShortcutRunner.shared.finish(url)
        case nil: break
        }
    }

    /// Types a request to her once she has been listening for a moment, within a minute.
    private static func ask(_ words: String, of conversation: Conversation) async {
        var quiet = 0
        for _ in 0..<600 where quiet < 12 {
            try? await Task.sleep(for: .milliseconds(100))
            quiet = conversation.stage == .live && conversation.activity == .listening ? quiet + 1 : 0
        }
        guard quiet >= 12 else { return }
        conversation.type(words)
    }

    func accept(_ connection: Connection) {
        settings.server = connection.server
        settings.secret = connection.secret
        if settings.mode == .demo { settings.mode = .automatic }
        offeredConnection = nil
        Task { await checkServer() }
    }

    /// Whether the token server is up and holds a key; the automatic mode follows it.
    func checkServer() async {
        do {
            serverReady = try await settings.tokenServer.health()
        } catch {
            serverReady = false
        }
        serverCheckedAt = .now
        UserDefaults.standard.set(serverReady, forKey: Self.readyKey)
    }

    // MARK: Debug scenes

    #if DEBUG
    /// `-personaShowcase`: a whole visit for a screen recording, from home and back.
    func playShowcase() async {
        guard let request = launch.showcase else { return }
        try? await Task.sleep(for: .seconds(2))
        summon(.control)
        guard let conversation else { return }
        await Self.ask(request, of: conversation)
        // Back into the island once her answer is said and a beat has passed.
        var settled = 0
        for _ in 0..<900 where settled < 25 {
            try? await Task.sleep(for: .milliseconds(100))
            let done = !conversation.receipts.isEmpty && conversation.activity == .listening && conversation.inputs.isEmpty
            settled = done ? settled + 1 : 0
        }
        await dismiss()
    }

    /// A conversation set up for a still screenshot.
    func stage(_ conversation: Conversation, emergence: CGFloat = 1) {
        self.conversation = conversation
        self.emergence = emergence
    }
    #endif
}
