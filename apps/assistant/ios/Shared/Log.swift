import Foundation

/// Lines the live check reads from the console, prefixed `[persona]`. Never a token, a key or a picture.
nonisolated enum Log {
    static func line(_ text: String) {
        print("[persona] \(text)")
        #if DEBUG
        LogFile.shared.append("[persona] \(text)")
        #endif
    }
}

#if DEBUG
/// Debug builds keep the console's `[persona]` lines in Documents/persona-log.txt too,
/// so a run the system started (the side button, the Action button) can be read
/// afterwards: `xcrun devicectl device copy from --domain-type appDataContainer
/// --domain-identifier ai.nuancelabs.assistant --source Documents/persona-log.txt`.
nonisolated final class LogFile: @unchecked Sendable {
    static let shared = LogFile()

    /// The file is cut back to its newest half when it passes this size.
    private static let limit = 512 * 1024
    private let queue = DispatchQueue(label: "ai.nuancelabs.assistant.log")
    private let url: URL? = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?
        .appending(path: "persona-log.txt")
    private let stamp: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withTime, .withColonSeparatorInTime, .withFractionalSeconds]
        formatter.timeZone = .current
        return formatter
    }()

    func append(_ line: String) {
        let now = Date.now
        queue.async { [self] in
            guard let url, let data = "\(stamp.string(from: now)) \(line)\n".data(using: .utf8) else { return }
            if let handle = try? FileHandle(forWritingTo: url) {
                defer { try? handle.close() }
                _ = try? handle.seekToEnd()
                try? handle.write(contentsOf: data)
                if let size = try? handle.offset(), size > Self.limit { trim(url) }
            } else {
                try? data.write(to: url)
            }
        }
    }

    private func trim(_ url: URL) {
        guard let data = try? Data(contentsOf: url) else { return }
        let tail = data.suffix(Self.limit / 2)
        let start = tail.firstIndex(of: UInt8(ascii: "\n")).map { tail.index(after: $0) } ?? tail.startIndex
        try? Data(tail[start...]).write(to: url)
    }
}
#endif
