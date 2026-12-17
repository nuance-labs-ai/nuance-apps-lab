import SwiftUI
import WidgetKit

@main
struct AssistantWidgets: WidgetBundle {
    var body: some Widget {
        PersonaLiveActivity()
        TimerLiveActivity()
        TalkControl()
        TalkWidget()
    }
}

/// "Talk to Mira" as a control: Control Center, the Lock Screen, and the Action
/// button (Settings, Action Button, Controls). Pressing it calls her up.
struct TalkControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "ai.nuancelabs.assistant.talk") {
            ControlWidgetButton(action: TalkToPersonaIntent()) {
                Label("Talk to Mira", systemImage: "person.wave.2.fill")
            }
        }
        .displayName("Talk to Mira")
        .description("Calls Mira up in the Dynamic Island.")
    }
}
