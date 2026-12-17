import CoreLocation
import Foundation

/// `weather`: from Open-Meteo (open-meteo.com), or MET Norway (api.met.no) when
/// Open-Meteo is slow or down. Neither needs a key.
enum WeatherTool {
    static func run(_ arguments: JSON, surface: ToolSurface, here: Whereabouts = .shared) async -> ToolOutput {
        let location: CLLocation
        let place: String
        do {
            if let named = arguments.text("place") {
                guard let item = try await PlaceTools.locate(named) else { return .failure("No place called \(named) was found.") }
                location = item.location
                place = item.addressRepresentations?.cityName ?? item.name ?? named
            } else {
                location = try await here.current()
                place = await here.name(location) ?? "Where you are"
            }
        } catch {
            return .failure(Whereabouts.explain(error))
        }

        let imperial = Locale.current.measurementSystem == .us
        let spot = location.coordinate
        guard let reading = await Forecast.reading(latitude: spot.latitude, longitude: spot.longitude, imperial: imperial) else {
            return .failure("The weather service didn't answer just now.")
        }

        let unit = imperial ? "°F" : "°C"
        let rain = reading.rainChance.map { "  ·  \($0)% rain" } ?? ""
        surface.show(Receipt(
            style: .weather,
            symbol: Conditions.symbol(reading.code, day: reading.isDay),
            title: Conditions.words(reading.code),
            detail: "\(place)\nH\u{00A0}\(Int(reading.high.rounded()))°  L\u{00A0}\(Int(reading.low.rounded()))°\(rain)",
            figure: "\(Int(reading.temperature.rounded()))°"
        ))
        var today: [String: JSON] = [
            "high": .number(reading.high.rounded()),
            "low": .number(reading.low.rounded()),
            "conditions": .string(Conditions.words(reading.todayCode)),
        ]
        if let chance = reading.rainChance { today["rain_chance_percent"] = .number(Double(chance)) }
        return .json([
            "place": .string(place),
            "units": .string(unit),
            "now": [
                "temperature": .number(reading.temperature.rounded()),
                "feels_like": .number(reading.feelsLike.rounded()),
                "conditions": .string(Conditions.words(reading.code)),
                "wind": .string("\(Int(reading.wind.rounded())) \(imperial ? "mph" : "km/h")"),
            ],
            "today": .object(today),
        ])
    }
}

/// The weather now and for the rest of today, from whichever service answers first.
nonisolated enum Forecast {
    /// What she is told and the card shows, in the phone's units; codes are WMO's.
    struct Reading: Equatable {
        var temperature, feelsLike, wind, high, low: Double
        var code, todayCode: Int
        var isDay: Bool
        var rainChance: Int?
    }

    /// How long Open-Meteo has before MET Norway is asked too: its day is fuller
    /// (the whole day's high and low, and the chance of rain).
    static let headStart: Duration = .seconds(1.5)

    static func reading(latitude: Double, longitude: Double, imperial: Bool) async -> Reading? {
        await withTaskGroup(of: Reading?.self) { group in
            group.addTask { await openMeteo(latitude: latitude, longitude: longitude, imperial: imperial) }
            group.addTask {
                guard (try? await Task.sleep(for: headStart)) != nil else { return nil }
                return await metNorway(latitude: latitude, longitude: longitude, imperial: imperial)
            }
            for await reading in group {
                guard let reading else { continue }
                group.cancelAll()
                return reading
            }
            return nil
        }
    }

    static func openMeteo(latitude: Double, longitude: Double, imperial: Bool) async -> Reading? {
        var url = URLComponents(string: "https://api.open-meteo.com/v1/forecast")!
        url.queryItems = [
            .init(name: "latitude", value: String(format: "%.4f", latitude)),
            .init(name: "longitude", value: String(format: "%.4f", longitude)),
            .init(name: "current", value: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day"),
            .init(name: "daily", value: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code"),
            .init(name: "timezone", value: "auto"),
            .init(name: "forecast_days", value: "1"),
            .init(name: "temperature_unit", value: imperial ? "fahrenheit" : "celsius"),
            .init(name: "wind_speed_unit", value: imperial ? "mph" : "kmh"),
        ]
        return await fetch(url.url).flatMap(Reading.init(openMeteo:))
    }

    static func metNorway(latitude: Double, longitude: Double, imperial: Bool) async -> Reading? {
        var url = URLComponents(string: "https://api.met.no/weatherapi/locationforecast/2.0/complete")!
        // MET Norway takes at most four decimals.
        url.queryItems = [
            .init(name: "lat", value: String(format: "%.4f", latitude)),
            .init(name: "lon", value: String(format: "%.4f", longitude)),
        ]
        return await fetch(url.url).flatMap { Reading(metNorway: $0, imperial: imperial) }
    }

    /// A service's JSON answer. MET Norway refuses requests that don't say who
    /// is asking, so every request names the app.
    private static func fetch(_ url: URL?) async -> JSON? {
        guard let url else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.setValue(WebSearch.agent, forHTTPHeaderField: "User-Agent")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return JSON.parse(data)
    }

    /// MET Norway's symbol ("partlycloudy_day", "lightrainshowers_night") as the
    /// WMO code `Conditions` reads, and whether it is day.
    static func code(metSymbol symbol: String) -> (code: Int, day: Bool) {
        let name = symbol.split(separator: "_").first.map(String.init) ?? symbol
        let code: Int = switch name {
        case _ where name.contains("thunder"): 95
        case _ where name.contains("sleet"): 68
        case "clearsky": 0
        case "fair": 1
        case "partlycloudy": 2
        case "cloudy": 3
        case "fog": 45
        case "lightrain": 61
        case "rain": 63
        case "heavyrain": 65
        case "lightrainshowers": 80
        case "rainshowers": 81
        case "heavyrainshowers": 82
        case "lightsnow": 71
        case "snow": 73
        case "heavysnow": 75
        case "lightsnowshowers", "snowshowers": 85
        case "heavysnowshowers": 86
        default: 2
        }
        return (code, !symbol.hasSuffix("_night"))
    }
}

nonisolated extension Forecast.Reading {
    /// Open-Meteo's answer, already in the units it was asked for.
    init?(openMeteo body: JSON) {
        guard let current = body["current"], let daily = body["daily"],
              let temperature = current["temperature_2m"]?.double,
              let code = current["weather_code"]?.int,
              let high = daily["temperature_2m_max"]?.array?.first?.double,
              let low = daily["temperature_2m_min"]?.array?.first?.double
        else { return nil }
        self.init(
            temperature: temperature,
            feelsLike: current["apparent_temperature"]?.double ?? temperature,
            wind: current["wind_speed_10m"]?.double ?? 0,
            high: high,
            low: low,
            code: code,
            todayCode: daily["weather_code"]?.array?.first?.int ?? code,
            isDay: current["is_day"]?.int != 0,
            rainChance: daily["precipitation_probability_max"]?.array?.first?.int
        )
    }

    /// MET Norway's `complete` forecast, in °C and m/s: the hour under way, and
    /// the hours left today (at least the next six) for the high and the low. It
    /// gives no chance of rain.
    init?(metNorway body: JSON, imperial: Bool, now: Date = .now, zone: TimeZone = .current) {
        let dates = ISO8601DateFormatter()
        let hours: [(time: Date, data: JSON)] = (body["properties"]?["timeseries"]?.array ?? []).compactMap { entry in
            guard let time = entry["time"]?.string.flatMap(dates.date(from:)), let data = entry["data"] else { return nil }
            return (time, data)
        }
        guard let current = hours.last(where: { $0.time <= now }) ?? hours.first,
              let details = current.data["instant"]?["details"],
              let celsius = details["air_temperature"]?.double,
              let symbol = (current.data["next_1_hours"] ?? current.data["next_6_hours"])?["summary"]?["symbol_code"]?.string
        else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
        let ahead = hours.filter { $0.time >= current.time }
        let today = ahead.filter { $0.time < midnight }
        let span = today.count >= 6 ? today : Array(ahead.prefix(6))
        let temperatures = span.compactMap { $0.data["instant"]?["details"]?["air_temperature"]?.double }
        let degrees = { (celsius: Double) in imperial ? celsius * 9 / 5 + 32 : celsius }
        let (code, day) = Forecast.code(metSymbol: symbol)
        let later = current.data["next_12_hours"]?["summary"]?["symbol_code"]?.string.map { Forecast.code(metSymbol: $0).code }
        self.init(
            temperature: degrees(celsius),
            feelsLike: degrees(details["apparent_air_temperature"]?.double ?? celsius),
            wind: (details["wind_speed"]?.double ?? 0) * (imperial ? 2.236_94 : 3.6),
            high: degrees(temperatures.max() ?? celsius),
            low: degrees(temperatures.min() ?? celsius),
            code: code,
            todayCode: later ?? code,
            isDay: day,
            rainChance: nil
        )
    }
}

/// WMO weather codes, as Open-Meteo sends them, in words and as SF Symbols.
/// 68 stands for sleet, which MET Norway names and Open-Meteo doesn't.
enum Conditions {
    static func words(_ code: Int) -> String {
        switch code {
        case 0: "Clear"
        case 1: "Mostly clear"
        case 2: "Partly cloudy"
        case 3: "Overcast"
        case 45, 48: "Fog"
        case 51, 53, 55: "Drizzle"
        case 56, 57, 66, 67: "Freezing rain"
        case 68: "Sleet"
        case 61, 63: "Rain"
        case 65: "Heavy rain"
        case 71, 73, 75, 77: "Snow"
        case 80, 81: "Showers"
        case 82: "Heavy showers"
        case 85, 86: "Snow showers"
        case 95: "Thunderstorms"
        case 96, 99: "Thunderstorms with hail"
        default: "Mixed"
        }
    }

    static func symbol(_ code: Int, day: Bool) -> String {
        switch code {
        case 0, 1: day ? "sun.max.fill" : "moon.stars.fill"
        case 2: day ? "cloud.sun.fill" : "cloud.moon.fill"
        case 3: "cloud.fill"
        case 45, 48: "cloud.fog.fill"
        case 51, 53, 55: "cloud.drizzle.fill"
        case 56, 57, 66, 67, 68: "cloud.sleet.fill"
        case 61, 63, 80, 81: "cloud.rain.fill"
        case 65, 82: "cloud.heavyrain.fill"
        case 71, 73, 75, 77, 85, 86: "cloud.snow.fill"
        case 95, 96, 99: "cloud.bolt.rain.fill"
        default: "cloud.sun.fill"
        }
    }
}
