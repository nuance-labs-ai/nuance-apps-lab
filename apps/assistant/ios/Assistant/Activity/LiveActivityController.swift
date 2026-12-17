import ActivityKit
import Foundation

/// Her Live Activity: requested when she is called up (the app is in front
/// then, as ActivityKit requires), so leaving the app puts her back in the
/// Dynamic Island; updated as she listens, speaks and asks; ended with her.
/// It keeps the activity's id, and ActivityKit's own calls run off the main actor.
final class LiveActivityController {
    typealias State = PersonaActivityAttributes.ContentState

    private var activityID: String?
    private var shown: State?
    private var pending: State?
    /// An alert owed with the next update: it opens the island over whatever is on screen.
    private var alert: AlertConfiguration?
    private var lastAlert: Date?
    private var flushing: Task<Void, Never>?
    /// ActivityKit budgets updates: at most one a second, the latest winning.
    private static let spacing: Duration = .seconds(1)
    /// The island stays open a few seconds after an alert; nothing opens it again sooner.
    private static let alertSpacing: TimeInterval = 4
    /// Updates wait this long after an alert, so a new status doesn't cut short the
    /// island's opening, which the press's own alert is.
    private static let alertHold: TimeInterval = 3.5

    /// Whether her activity is running: she can be seen in the Dynamic Island.
    var isRunning: Bool { activityID != nil }

    /// Opens the island once more on what it shows now, as when she's called again.
    func announce(_ state: State) {
        guard let id = activityID else { return }
        lastAlert = .now
        Task { await Self.push(id, state, alert: Self.open(state.line)) }
    }

    /// `announce` opens the island over whatever is on screen as she arrives, for
    /// a start nobody is looking at the app for.
    func start(_ state: State, announce: Bool = false) {
        Self.endAll()
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = PersonaActivityAttributes(startedAt: .now)
        let content = ActivityContent(state: state, staleDate: nil)
        do {
            let activity = announce
                ? try Activity.request(attributes: attributes, content: content, pushType: nil, style: .standard,
                                       alertConfiguration: Self.open(state.line), start: .now)
                : try Activity.request(attributes: attributes, content: content, pushType: nil)
            activityID = activity.id
            shown = state
            lastAlert = announce ? .now : nil
            Log.line("live activity started\(announce ? " in the island" : "")")
        } catch {
            Log.line("live activity refused: \(error.localizedDescription)")
        }
    }

    /// `announce` opens the island over whatever is on screen when she asks
    /// something, while she's there and the app isn't in front.
    func update(_ state: State, announce: Bool = false) {
        guard activityID != nil, state != shown else { return }
        if announce, let news = Self.news(state, after: pending ?? shown),
           lastAlert.map({ Date.now.timeIntervalSince($0) >= Self.alertSpacing }) ?? true {
            alert = Self.open(news)
            lastAlert = .now
        }
        pending = state
        guard flushing == nil else { return }
        flushing = Task { [weak self] in
            while let self, self.pending != nil, self.activityID != nil {
                if let last = self.lastAlert, Date.now.timeIntervalSince(last) < Self.alertHold {
                    try? await Task.sleep(for: .seconds(Self.alertHold - Date.now.timeIntervalSince(last)))
                    continue
                }
                guard let next = self.pending, let id = self.activityID else { break }
                self.pending = nil
                self.shown = next
                let alert = self.alert
                self.alert = nil
                await Self.push(id, next, alert: alert)
                try? await Task.sleep(for: Self.spacing)
            }
            self?.flushing = nil
        }
    }

    func end(_ line: String) {
        guard let id = activityID else { return }
        activityID = nil
        flushing?.cancel()
        flushing = nil
        pending = nil
        shown = nil
        Task { await Self.finish(id, State(mode: .ended, line: line)) }
    }

    /// What's worth opening the island for: a new question, which waits on the
    /// person. The press already opened it; opening it again as she joins, or as
    /// she replies, makes it bounce, since iOS closes it a few seconds after each opening.
    private static func news(_ state: State, after previous: State?) -> String? {
        guard let question = state.question, question.id != previous?.question?.id else { return nil }
        return question.title
    }

    /// An alert that opens the island without a sound: Quiet.caf is silence, as
    /// she's in a conversation, not sending a notification.
    private static func open(_ body: String) -> AlertConfiguration {
        AlertConfiguration(title: "Mira", body: "\(body)", sound: .named("Quiet.caf"))
    }

    /// Activities a previous launch left running: those there now, never one requested after.
    static func endAll() {
        let stale = Set(Activity<PersonaActivityAttributes>.activities.map(\.id))
        guard !stale.isEmpty else { return }
        Task { await finish(stale) }
    }

    private nonisolated static func push(_ id: String, _ state: State, alert: AlertConfiguration? = nil) async {
        guard let activity = Activity<PersonaActivityAttributes>.activities.first(where: { $0.id == id }) else { return }
        await activity.update(ActivityContent(state: state, staleDate: nil), alertConfiguration: alert)
    }

    private nonisolated static func finish(_ id: String, _ state: State) async {
        guard let activity = Activity<PersonaActivityAttributes>.activities.first(where: { $0.id == id }) else { return }
        await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .immediate)
    }

    private nonisolated static func finish(_ ids: Set<String>) async {
        for activity in Activity<PersonaActivityAttributes>.activities where ids.contains(activity.id) {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
