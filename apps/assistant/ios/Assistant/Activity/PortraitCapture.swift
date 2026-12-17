import CoreImage
import LiveKit

/// Her live video as pictures for the Dynamic Island. Every second and a half a
/// frame becomes a small square JPEG of her head and shoulders in
/// `IslandPortrait`'s keychain group, and `onPortrait` names it on the main
/// actor. The last few stay, since the island may still be drawing one of them.
nonisolated final class PortraitCapture: NSObject, VideoRenderer, @unchecked Sendable {
    static let interval: TimeInterval = 1.5
    private static let kept = 3

    private let onPortrait: @MainActor @Sendable (String) -> Void
    private let context = CIContext()
    private let lock = NSLock()
    private var lastCapture = Date.distantPast
    private var count = 0
    private weak var track: RemoteVideoTrack?

    init(onPortrait: @escaping @MainActor @Sendable (String) -> Void) {
        self.onPortrait = onPortrait
        super.init()
    }

    /// Takes her frames from this track from now on, and none from the one before.
    @MainActor
    func follow(_ next: RemoteVideoTrack?) {
        guard next !== track else { return }
        track?.remove(videoRenderer: self)
        track = next
        next?.add(videoRenderer: self)
    }

    // The room streams her whole picture whatever its renderers say: it runs without adaptive stream.
    @MainActor var isAdaptiveStreamEnabled: Bool { false }
    @MainActor var adaptiveStreamSize: CGSize { .zero }

    func render(frame: VideoFrame) {
        let number = lock.withLock { () -> Int? in
            guard Date.now.timeIntervalSince(lastCapture) >= Self.interval else { return nil }
            lastCapture = .now
            count += 1
            return count
        }
        guard let number, let buffer = frame.toCVPixelBuffer() else { return }
        // Small and quick: a 252-pixel JPEG every second and a half, on LiveKit's render queue.
        let image = Self.thumbnail(CIImage(cvPixelBuffer: buffer), side: CGFloat(IslandPortrait.side))
        guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB),
              let data = context.jpegRepresentation(of: image, colorSpace: sRGB, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.8])
        else { return }
        let name = IslandPortrait.name(number)
        guard IslandPortrait.store(data, as: name) else {
            if number == 1 { Task { @MainActor in Log.line("island portrait: the keychain refused it") } }
            return
        }
        IslandPortrait.remove(IslandPortrait.name(number - Self.kept))
        let onPortrait = onPortrait
        Task { @MainActor in onPortrait(name) }
    }

    /// How much of a frame's short side the portrait keeps: her head and shoulders,
    /// closer than her stage shows her, so she reads at the island's 84 points.
    static let zoom: CGFloat = 0.6
    /// Where the portrait's centre sits, up from the frame's foot: her face, a little above the middle.
    static let centre: CGFloat = 0.55

    /// A square around her face, scaled to `side` pixels and placed at the origin.
    static func thumbnail(_ image: CIImage, side: CGFloat) -> CIImage {
        let extent = image.extent
        let edge = min(extent.width, extent.height) * zoom
        let y = min(max(extent.minY, extent.minY + extent.height * centre - edge / 2), extent.maxY - edge)
        let square = CGRect(x: extent.midX - edge / 2, y: y, width: edge, height: edge)
        let scale = side / edge
        return image
            .cropped(to: square)
            .transformed(by: CGAffineTransform(translationX: -square.minX, y: -square.minY))
            .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    }
}
