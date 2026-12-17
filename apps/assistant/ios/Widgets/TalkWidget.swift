import AppIntents
import SwiftUI
import WidgetKit

/// Mira on the Home Screen: her face, and one tap calls her up into the Dynamic
/// Island, as the Action button does without the hold.
struct TalkWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ai.nuancelabs.assistant.widget", provider: TalkTimeline()) { _ in
            TalkWidgetView()
                .containerBackground(for: .widget) { Color.black }
        }
        .configurationDisplayName("Talk to Mira")
        .description("One tap calls Mira up in the Dynamic Island.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

/// The widget never changes: one entry, never refreshed.
nonisolated struct TalkTimeline: TimelineProvider {
    nonisolated struct Entry: TimelineEntry {
        let date: Date
    }

    func placeholder(in context: Context) -> Entry { Entry(date: .now) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry(date: .now)], policy: .never))
    }
}

/// Her portrait filling the widget, with a black "Talk to Mira" pill at its foot.
private struct TalkWidgetView: View {
    var body: some View {
        Button(intent: TalkToPersonaIntent()) {
            ZStack(alignment: .bottom) {
                Image("PersonaHome")
                    .resizable()
                    .scaledToFill()
                HStack(spacing: 6) {
                    Image(systemName: "person.wave.2.fill")
                        .font(.system(size: 12, weight: .semibold))
                    Text("Talk to Mira")
                        .font(.system(size: 13, weight: .semibold))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 12)
                .frame(height: 30)
                .background(Color.black.opacity(0.78), in: .capsule)
                .padding(.bottom, 12)
            }
        }
        .buttonStyle(.plain)
    }
}
