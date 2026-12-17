import PDFKit
import UIKit
import UniformTypeIdentifiers

/// Something the person gave her to look at: the screenshot she was called up
/// with, a photo, or a file. She sees it through `look_at_picture`, as
/// pictures and, for a file, its words.
nonisolated struct Shared: Identifiable, Sendable {
    enum Kind: String, Sendable {
        case screenshot, photo, file
    }

    let id = UUID()
    let kind: Kind
    /// A file's name, as it was saved.
    var name: String?
    /// The picture, or a file's first pages, as `data:` URLs.
    var pictures: [String] = []
    /// A file's words, clipped to what one tool result carries.
    var text: String?
    /// How many pages a file has, when it has pages.
    var pages: Int?
    /// What shows on screen while she reads it: the picture, or a file's first page.
    var preview: UIImage?

    /// A file's first pages go to her as pictures, up to this many.
    static let pagesShown = 3
    /// A file's words past this are left out.
    static let textChars = 12_000
    /// What the file picker offers: what she can read.
    static let readable: [UTType] = [.pdf, .image, .text]

    /// What the person says as they hand it over, typed into the conversation for her.
    var offer: String {
        switch kind {
        case .screenshot: "I just sent you a picture of what's in front of me."
        case .photo: "I'm sharing a photo with you."
        case .file: "I'm sharing a file with you\(name.map { ": \($0)" } ?? "")."
        }
    }

    /// The tool result: what this is, a file's words, and its pictures.
    var output: ToolOutput {
        var about: [String: JSON] = ["shared": .string(summary)]
        if let name { about["name"] = .string(name) }
        if let pages { about["pages"] = .number(Double(pages)) }
        if let text { about["text"] = .string(text) }
        let words = JSON.object(about)
        return pictures.isEmpty ? .json(words) : .parts(text: words.text, images: pictures)
    }

    private var summary: String {
        switch kind {
        case .screenshot: return "attached: what was in front of them on their phone when they called you up"
        case .photo: return "attached: a photo they shared with you"
        case .file:
            if pictures.isEmpty { return "a file they shared with you; its words are in text" }
            if let pages, pages > pictures.count {
                return "attached: the first \(pictures.count) of the \(pages) pages of a file they shared with you; all its words are in text"
            }
            return text == nil ? "attached: a file they shared with you" : "attached: a file they shared with you; its words are in text"
        }
    }
}

nonisolated extension Shared {
    /// The picture a Shortcut called her up with; nil when the bytes aren't a picture.
    static func screenshot(_ data: Data) -> Shared? {
        guard let image = UIImage(data: data), let picture = Self.jpeg(image) else { return nil }
        return Shared(kind: .screenshot, pictures: [picture], preview: image)
    }

    static func photo(_ image: UIImage) -> Shared? {
        guard let picture = Self.jpeg(image) else { return nil }
        return Shared(kind: .photo, pictures: [picture], preview: image)
    }

    /// A file the person picked: a PDF's first pages and its words, a picture, or a
    /// text file's words. The caller holds any security scope the URL needs.
    static func file(at url: URL) throws -> Shared {
        let name = url.lastPathComponent
        let type = UTType(filenameExtension: url.pathExtension) ?? .data
        let data = try Data(contentsOf: url)
        if type.conforms(to: .pdf) {
            guard let document = PDFDocument(data: data), document.pageCount > 0 else { throw ShareError.unreadable(name) }
            let shown = (0..<min(document.pageCount, pagesShown)).compactMap { document.page(at: $0) }
                .map { $0.thumbnail(of: CGSize(width: PictureTool.longSide, height: PictureTool.longSide), for: .mediaBox) }
            let words = document.string.flatMap(clip)
            return Shared(kind: .file, name: name, pictures: shown.compactMap(Self.jpeg), text: words,
                          pages: document.pageCount, preview: shown.first)
        }
        if type.conforms(to: .image) {
            guard let image = UIImage(data: data), let picture = Self.jpeg(image) else { throw ShareError.unreadable(name) }
            return Shared(kind: .file, name: name, pictures: [picture], preview: image)
        }
        if type.conforms(to: .text), let words = (String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1)).flatMap(clip) {
            return Shared(kind: .file, name: name, text: words)
        }
        throw ShareError.unreadable(name)
    }

    /// Words trimmed, and clipped to `textChars`; nil when there are none.
    static func clip(_ words: String) -> String? {
        let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return trimmed.count > textChars ? String(trimmed.prefix(textChars)) + " [the rest is left out]" : trimmed
    }

    private static func jpeg(_ image: UIImage) -> String? {
        PictureTool.jpeg(image).map { "data:image/jpeg;base64," + $0.base64EncodedString() }
    }
}

/// A file she can't read.
nonisolated enum ShareError: LocalizedError {
    case unreadable(String)

    var errorDescription: String? {
        switch self {
        case .unreadable(let name): "Mira can't read \(name). She reads photos, PDFs and text files."
        }
    }
}
