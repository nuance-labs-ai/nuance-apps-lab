import ActivityKit
import AlarmKit
import SwiftUI
import WidgetKit

/// The countdown of a timer Mira set, which AlarmKit runs as a Live Activity:
/// in the Dynamic Island and on the Lock Screen until it rings.
struct TimerLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AlarmAttributes<TimerMetadata>.self) { context in
            HStack(spacing: 14) {
                Image(systemName: "timer")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(Brand.amber)
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.attributes.metadata?.label ?? "Timer")
                        .font(.system(size: 16, weight: .semibold))
                    Text("Set by Mira")
                        .font(.system(size: 13))
                        .foregroundStyle(.white.opacity(0.6))
                }
                Spacer()
                Remaining(mode: context.state.mode)
                    .font(.system(size: 34, weight: .semibold, design: .rounded))
                    .foregroundStyle(Brand.amber)
            }
            .foregroundStyle(.white)
            .padding(16)
            .activityBackgroundTint(Color.black.opacity(0.82))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.attributes.metadata?.label ?? "Timer", systemImage: "timer")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Brand.amber)
                        .padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Remaining(mode: context.state.mode)
                        .font(.system(size: 30, weight: .semibold, design: .rounded))
                        .foregroundStyle(Brand.amber)
                        .padding(.trailing, 6)
                }
            } compactLeading: {
                Image(systemName: "timer").foregroundStyle(Brand.amber)
            } compactTrailing: {
                Remaining(mode: context.state.mode)
                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                    .foregroundStyle(Brand.amber)
                    .frame(maxWidth: 52)
            } minimal: {
                Image(systemName: "timer").foregroundStyle(Brand.amber)
            }
            .keylineTint(Brand.amber)
        }
    }
}

/// Time left, counting down while it runs.
private struct Remaining: View {
    let mode: AlarmPresentationState.Mode

    var body: some View {
        switch mode {
        case .countdown(let countdown):
            Text(timerInterval: Date.now...max(Date.now, countdown.fireDate), countsDown: true)
                .monospacedDigit()
                .multilineTextAlignment(.trailing)
        case .paused(let paused):
            Text(Duration.seconds(max(0, paused.totalCountdownDuration - paused.previouslyElapsedDuration)).formatted(.time(pattern: .minuteSecond)))
                .monospacedDigit()
        default:
            Text("Done")
        }
    }
}
