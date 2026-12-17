import SwiftUI

// MARK: Number

/// A whole number on a stepper, large enough to read at a glance.
struct NumberInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var value: Double = 0

    var body: some View {
        VStack(spacing: 18) {
            HStack {
                step("minus", by: -1)
                Spacer()
                VStack(spacing: 0) {
                    Text(value.formatted(.number.precision(.fractionLength(0))))
                        .font(Face.words(66))
                        .monospacedDigit()
                        .foregroundStyle(Palette.ink)
                        .contentTransition(.numericText(value: value))
                    if let unit = request.unit {
                        Text(unit.uppercased())
                            .font(Face.label(11))
                            .tracking(0.9)
                            .foregroundStyle(Palette.inkTertiary)
                    }
                }
                Spacer()
                step("plus", by: 1)
            }
            PrimaryButton(title: "Done") { answer(.number(value)) }
        }
        .sensoryFeedback(.selection, trigger: value)
        .onAppear { value = request.number.rounded() }
    }

    private func step(_ symbol: String, by direction: Double) -> some View {
        let next = value + direction * max(1, request.step)
        let allowed = request.range.contains(next)
        return Button {
            withAnimation(.snappy) { value = next }
        } label: {
            Image(systemName: symbol)
                .font(.system(size: 22, weight: .bold))
                .foregroundStyle(allowed ? Palette.ink : Palette.inkTertiary)
                .frame(width: 64, height: 64)
                .background(allowed ? Palette.fill : Palette.fill.opacity(0.5), in: .circle)
        }
        .buttonStyle(Pressable())
        .disabled(!allowed)
        .accessibilityLabel(direction < 0 ? "Fewer" : "More")
    }
}

// MARK: Slider

/// A value along a range.
struct SliderInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var value: Double = 0

    var body: some View {
        VStack(spacing: 16) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(shown(value))
                    .font(Face.words(54))
                    .monospacedDigit()
                    .foregroundStyle(Palette.ink)
                    .contentTransition(.numericText(value: value))
                if let unit = request.unit {
                    Text(unit).font(Face.ui(17, .medium)).foregroundStyle(Palette.inkSecondary)
                }
            }
            .frame(maxWidth: .infinity)
            Slider(value: $value, in: request.range, step: request.step) {
                Text(request.title)
            } minimumValueLabel: {
                Text(shown(request.range.lowerBound)).font(Face.ui(13)).foregroundStyle(Palette.inkTertiary)
            } maximumValueLabel: {
                Text(shown(request.range.upperBound)).font(Face.ui(13)).foregroundStyle(Palette.inkTertiary)
            }
            .tint(.black)
            PrimaryButton(title: "Done") { answer(.number(value)) }
        }
        .onAppear { value = request.number }
    }

    private func shown(_ number: Double) -> String {
        number.formatted(.number.precision(.fractionLength(request.step < 1 ? 1 : 0)))
    }
}

// MARK: Date and time

/// A day, a time, or both: quick picks that answer at a tap, and the system's
/// picker for anything else.
struct WhenInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var date = Date.now

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if request.kind == .dateTime {
                QuickPicks(picks: Self.picks(around: request.date), chosen: nil) { picked in
                    date = picked
                    answer(.date(picked))
                }
            }
            switch request.kind {
            case .date:
                DatePicker("Day", selection: $date, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .labelsHidden()
                    .frame(maxHeight: 330)
            case .time:
                DatePicker("Time", selection: $date, displayedComponents: .hourAndMinute)
                    .datePickerStyle(.wheel)
                    .labelsHidden()
                    .frame(maxWidth: .infinity, maxHeight: 170)
                    .clipped()
            default:
                HStack {
                    Text("Or pick")
                        .font(Face.ui(16, .medium))
                        .foregroundStyle(Palette.inkSecondary)
                    Spacer()
                    DatePicker("When", selection: $date, in: Date.now..., displayedComponents: [.date, .hourAndMinute])
                        .labelsHidden()
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(Palette.fill, in: .rect(cornerRadius: 18, style: .continuous))
            }
            PrimaryButton(title: request.kind == .date ? Spoken.day(date) : request.kind == .time ? Spoken.time(date) : Spoken.moment(date),
                          symbol: "checkmark") {
                answer(.date(date))
            }
        }
        .tint(.black)
        .onAppear { date = request.date }
    }

    /// Times people usually mean, after now: her own suggestion first.
    static func picks(around suggested: Date, now: Date = .now, calendar: Calendar = .current) -> [(label: String, value: Date)] {
        func at(_ day: Date, _ hour: Int) -> Date? { calendar.date(bySettingHour: hour, minute: 0, second: 0, of: day) }
        let today = calendar.startOfDay(for: now)
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: today) ?? today
        let minute = calendar.wholeMinute(now)
        let inAnHour = calendar.date(byAdding: .minute, value: 60 - calendar.component(.minute, from: minute) % 5, to: minute)
        let candidates: [(String, Date?)] = [
            (Spoken.moment(suggested, now: now), suggested),
            ("In an hour", inAnHour),
            ("This evening", at(today, 18)),
            ("Tonight", at(today, 20)),
            ("Tomorrow morning", at(tomorrow, 9)),
            ("Tomorrow evening", at(tomorrow, 18)),
        ]
        var picks: [(label: String, value: Date)] = []
        for (label, date) in candidates {
            guard let date, date > now.addingTimeInterval(5 * 60),
                  !picks.contains(where: { abs($0.value.timeIntervalSince(date)) < 60 }) else { continue }
            picks.append((label, date))
            if picks.count == 4 { break }
        }
        return picks
    }
}

// MARK: Duration

/// How long: quick picks that answer at a tap, or hours and minutes on wheels.
struct DurationInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var hours = 0
    @State private var minutes = 5

    private static let picks: [(label: String, value: Int)] = [
        ("1 min", 60), ("3 min", 180), ("5 min", 300), ("10 min", 600), ("15 min", 900), ("30 min", 1_800), ("1 hr", 3_600),
    ]

    private var seconds: Int { hours * 3_600 + minutes * 60 }

    var body: some View {
        VStack(spacing: 14) {
            QuickPicks(picks: Self.picks, chosen: seconds) { picked in
                hours = picked / 3_600
                minutes = (picked % 3_600) / 60
                answer(.duration(TimeInterval(picked)))
            }
            HStack(spacing: 0) {
                wheel($hours, 0..<24, unit: "hr")
                wheel($minutes, 0..<60, unit: "min")
            }
            .frame(height: 150)
            PrimaryButton(title: "Start \(Spoken.duration(TimeInterval(seconds)))", symbol: "timer", enabled: seconds > 0) {
                answer(.duration(TimeInterval(seconds)))
            }
        }
        .onAppear {
            let total = Int(request.number)
            hours = min(23, total / 3_600)
            minutes = (total % 3_600) / 60
        }
    }

    private func wheel(_ value: Binding<Int>, _ range: Range<Int>, unit: String) -> some View {
        HStack(spacing: 4) {
            Picker(unit, selection: value) {
                ForEach(range, id: \.self) { Text("\($0)").tag($0) }
            }
            .pickerStyle(.wheel)
            .frame(width: 80)
            .clipped()
            Text(unit)
                .font(Face.ui(16, .semibold))
                .foregroundStyle(Palette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
    }
}
