import CoreLocation
import MapKit

/// Where the phone is, asked for when a tool or a control needs it.
final class Whereabouts {
    static let shared = Whereabouts()

    enum Problem: Error {
        case denied, unknown, timedOut
    }

    private var recent: CLLocation?

    /// The phone's location: a recent fix, or the next one within `timeout`.
    func current(timeout: Duration = .seconds(8)) async throws -> CLLocation {
        if let recent, recent.timestamp.timeIntervalSinceNow > -120 { return recent }
        // Holding the session for the wait asks for when-in-use access, once.
        let session = CLServiceSession(authorization: .whenInUse)
        defer { withExtendedLifetime(session) {} }
        let location = try await withThrowingTaskGroup(of: CLLocation.self) { group in
            group.addTask {
                for try await update in CLLocationUpdate.liveUpdates() {
                    if let location = update.location { return location }
                    if update.authorizationDenied || update.authorizationDeniedGlobally { throw Problem.denied }
                }
                throw Problem.unknown
            }
            group.addTask {
                try await Task.sleep(for: timeout)
                throw Problem.timedOut
            }
            defer { group.cancelAll() }
            guard let first = try await group.next() else { throw Problem.unknown }
            return first
        }
        recent = location
        return location
    }

    /// A neighbourhood and city for a spot, such as "Mission District, San Francisco".
    func name(_ location: CLLocation) async -> String? {
        guard let request = MKReverseGeocodingRequest(location: location),
              let item = try? await request.mapItems.first else { return nil }
        return item.addressRepresentations?.cityWithContext ?? item.address?.shortAddress ?? item.name
    }

    static func explain(_ error: Error) -> String {
        switch error as? Problem {
        case .denied: "The person hasn't let Mira use their location. They can allow it in Settings, under Mira."
        case .timedOut: "The phone couldn't tell where it is just now."
        default: "The phone doesn't know where it is."
        }
    }
}

/// `find_places` and `directions`, through Apple Maps' own search.
final class PlaceTools {
    private let here: Whereabouts
    /// What the last searches found, by `PlaceTools.key` of their names, so directions
    /// and calls go to the very place she offered.
    private var found: [String: MKMapItem] = [:]

    init(here: Whereabouts = .shared) {
        self.here = here
    }

    /// A name as places are found by: its letters and digits, in lower case, so
    /// "Spro Coffee Lab" finds "SPRO CoffeeLab".
    static func key(_ name: String) -> String {
        name.lowercased().filter { $0.isLetter || $0.isNumber }
    }

    /// A place the last searches found, by its whole name, with its phone number
    /// when Maps has one.
    func place(named name: String) -> (name: String, number: String?)? {
        guard let item = found[Self.key(name)] else { return nil }
        return (item.name ?? name, item.phoneNumber)
    }

    func find(_ arguments: JSON) async -> ToolOutput {
        guard let query = arguments.text("query") else { return .failure("find_places needs a query.") }
        let center: CLLocation
        do {
            if let near = arguments.text("near") {
                guard let place = try await Self.locate(near) else { return .failure("No place called \(near) was found.") }
                center = place.location
            } else {
                center = try await here.current()
            }
        } catch {
            return .failure(Whereabouts.explain(error))
        }
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = query
        request.resultTypes = [.pointOfInterest, .address]
        request.region = MKCoordinateRegion(center: center.coordinate, latitudinalMeters: 8_000, longitudinalMeters: 8_000)
        do {
            let items = try await MKLocalSearch(request: request).start().mapItems
                .sorted { $0.location.distance(from: center) < $1.location.distance(from: center) }
                .prefix(6)
            for item in items { if let name = item.name { found[Self.key(name)] = item } }
            return .json(["places": .array(items.enumerated().map { index, item in
                var place: [String: JSON] = [
                    "number": .number(Double(index + 1)),
                    "name": .string(item.name ?? "Unnamed place"),
                    "distance": .string(Self.distance(item.location.distance(from: center))),
                ]
                if let street = item.address?.shortAddress { place["street"] = .string(street) }
                // Its number stays here: call finds it again by the place's name.
                if item.phoneNumber != nil { place["can_call"] = true }
                if let url = item.url { place["website"] = .string(url.absoluteString) }
                if let kind = item.pointOfInterestCategory { place["kind"] = .string(Self.kind(kind)) }
                return .object(place)
            })])
        } catch {
            return .json(["places": [], "note": .string("Nothing matched \(query) nearby.")])
        }
    }

    func directions(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let destination = arguments.text("destination") else { return .failure("directions needs a destination.") }
        let item: MKMapItem
        if let known = found[Self.key(destination)] {
            item = known
        } else {
            guard let located = try? await Self.locate(destination) else { return .failure("No place called \(destination) was found.") }
            item = located
        }
        let modes = [
            "driving": MKLaunchOptionsDirectionsModeDriving,
            "walking": MKLaunchOptionsDirectionsModeWalking,
            "transit": MKLaunchOptionsDirectionsModeTransit,
            "cycling": MKLaunchOptionsDirectionsModeCycling,
        ]
        let mode = arguments.text("mode").flatMap { modes[$0] != nil ? $0 : nil } ?? "driving"
        guard item.openInMaps(launchOptions: [MKLaunchOptionsDirectionsModeKey: modes[mode] ?? MKLaunchOptionsDirectionsModeDriving]) else {
            return .failure("Maps couldn't be opened.")
        }
        surface.show(Receipt(style: .directions, title: item.name ?? destination, detail: "\(mode.capitalized) directions in Maps"))
        return .json(["opened": true, "destination": .string(item.name ?? destination), "mode": .string(mode)])
    }

    /// The first place a name or address finds.
    static func locate(_ text: String) async throws -> MKMapItem? {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = text
        return try await MKLocalSearch(request: request).start().mapItems.first
    }

    static func distance(_ meters: CLLocationDistance) -> String {
        Measurement(value: meters, unit: UnitLength.meters)
            .formatted(.measurement(width: .abbreviated, usage: .road, numberFormatStyle: .number.precision(.fractionLength(0...1))))
    }

    private static func kind(_ category: MKPointOfInterestCategory) -> String {
        category.rawValue.replacingOccurrences(of: "MKPOICategory", with: "").lowercased()
    }
}
