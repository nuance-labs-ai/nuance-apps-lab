import UIKit

/// `look_at_picture`, which hands her what the person gave her to look at, and
/// the JPEG every picture for her is shrunk to.
nonisolated enum PictureTool {
    /// The long side of every picture for her, in pixels: small enough for one tool result.
    static let longSide: CGFloat = 1_280

    /// At most `longSide` pixels on its long side, as a JPEG.
    static func jpeg(_ image: UIImage, longSide: CGFloat = PictureTool.longSide) -> Data? {
        let scale = min(1, longSide / max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        return resized.jpegData(compressionQuality: 0.72)
    }

    @MainActor
    static func run(on surface: ToolSurface) -> ToolOutput {
        guard let shared = surface.shared else { return .failure("They haven't given you anything to look at: no picture and no file.") }
        surface.sharedSeen()
        return shared.output
    }
}
