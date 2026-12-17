import Foundation

/// Phone numbers, kept out of every text the app sends her. Nuance Live ends a
/// session for a policy violation when a tool's result, or her answer from it,
/// holds a phone number to call; numbers stay on the phone, on its cards,
/// and the tools that call or text take a name instead.
///
/// The shapes are the ones the runtime looks for, read
/// whatever words come before them: the runtime ends a session only for a
/// number after a word such as "call" or "phone", but a page or a note says
/// "Phone:" in too many ways to tell.
nonisolated enum PhoneNumbers {
    static let placeholder = "[phone number left out]"

    /// A hyphen, a space or a dot between groups; Unicode dashes count as hyphens.
    private static let dash = #"\-\x{2010}-\x{2015}\x{2212}"#
    private static let shape: NSRegularExpression = {
        let parts = [
            // International: a plus sign, then two to six groups.
            #"\+\s?[0-9]{1,3}(?:[\s\#(dash)]?\(?[0-9]{1,4}\)?){2,6}"#,
            // North American: (415) 844-0650, 1 800 273 8255, 415.844.0650.
            #"(?:\b1[\s.\#(dash)]?)?(?:\([0-9]{3}\)|\b[0-9]{3})[\s.\#(dash)]?[0-9]{3}[\s.\#(dash)][0-9]{4}\b"#,
            // Ten digits in a row, or eleven after a 1.
            #"\b1?[0-9]{10}\b"#,
            // Local: 1-555-0199, 555-0199, 555 0199.
            #"\b1[\s.\#(dash)][0-9]{3}[\s.\#(dash)][0-9]{4}\b|\b[0-9]{3}[\s\#(dash)][0-9]{4}\b"#,
        ]
        return try! NSRegularExpression(pattern: parts.joined(separator: "|"))
    }()
    /// How many digits a number after a plus sign has (E.164).
    private static let international = 8...15

    /// `text` with each phone number in it replaced by `placeholder`.
    static func redacted(_ text: String) -> String {
        let source = text as NSString
        var out = text
        // From the end, so the ranges still to replace stay where they were.
        for match in shape.matches(in: text, range: NSRange(location: 0, length: source.length)).reversed() {
            let found = source.substring(with: match.range)
            let digits = found.filter(\.isASCII).filter(\.isNumber).count
            if found.hasPrefix("+"), !international.contains(digits) { continue }
            if decimal(source, match.range) { continue }
            guard let range = Range(match.range, in: out) else { continue }
            out.replaceSubrange(range, with: placeholder)
        }
        return out
    }

    /// Whether the digits at `range` sit beside a decimal point ("37.7749295000"),
    /// so belong to a number with decimals.
    private static func decimal(_ text: NSString, _ range: NSRange) -> Bool {
        func digit(at index: Int) -> Bool {
            guard index >= 0, index < text.length, let scalar = Unicode.Scalar(text.character(at: index)) else { return false }
            return ("0"..."9").contains(Character(scalar))
        }
        func point(at index: Int) -> Bool { index >= 0 && index < text.length && text.character(at: index) == 0x2E }
        let after = range.location + range.length
        return (point(at: after) && digit(at: after + 1)) || (point(at: range.location - 1) && digit(at: range.location - 2))
    }
}
