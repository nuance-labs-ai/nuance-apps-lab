import AVKit
import LiveKit
import SwiftUI
import UIKit

/// Mira over other apps: a picture-in-picture window of her live video. iOS
/// starts one only from an app on screen, so it begins as the person leaves her
/// screen with her on it, and floats over whatever they open next until the
/// conversation ends; tapping it brings them back to her screen.
final class PictureInPicture: NSObject, AVPictureInPictureControllerDelegate {
    /// Square, as her video and her stage are.
    static let size = CGSize(width: 540, height: 540)

    let renderer: PiPRenderer
    private let window: PiPWindowController
    private var controller: AVPictureInPictureController?
    private weak var track: RemoteVideoTrack?
    private(set) var isActive = false
    /// Her video has drawn its first frame in the window: the arriving words are gone for good.
    private var hasVideo = false

    override init() {
        let layer = AVSampleBufferDisplayLayer()
        renderer = PiPRenderer(layer: layer)
        window = PiPWindowController(layer: layer)
        super.init()
    }

    /// Whether leaving the app now would float her window.
    var isPossible: Bool { controller?.isPictureInPicturePossible ?? false }

    /// Her picture on the stage, where the window comes from and returns to.
    func attach(to view: UIView) {
        guard AVPictureInPictureController.isPictureInPictureSupported() else {
            Log.line("live window: not supported here")
            return
        }
        if let controller {
            guard controller.contentSource?.activeVideoCallSourceView !== view else { return }
            controller.contentSource = .init(activeVideoCallSourceView: view, contentViewController: window)
            Log.line("live window: her square changed")
            return
        }
        let made = AVPictureInPictureController(contentSource: .init(activeVideoCallSourceView: view, contentViewController: window))
        made.canStartPictureInPictureAutomaticallyFromInline = true
        made.delegate = self
        controller = made
        possible = made.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { controller, _ in
            let now = controller.isPictureInPicturePossible
            Task { @MainActor in Log.line("live window \(now ? "ready" : "not ready")") }
        }
    }

    private var possible: NSKeyValueObservation?

    /// Makes the window's controller again, for the same square. One made while a
    /// cold-started app was still opening stays impossible for two seconds after the
    /// app is on screen.
    func renew() {
        guard let controller, !isActive, !controller.isPictureInPicturePossible,
              let view = controller.contentSource?.activeVideoCallSourceView else { return }
        possible = nil
        controller.delegate = nil
        self.controller = nil
        Log.line("live window: made again, with the app on screen")
        attach(to: view)
    }

    /// Feeds the window from her video track from now on, and from none before it.
    func follow(_ next: RemoteVideoTrack?) {
        guard next !== track else { return }
        track?.remove(videoRenderer: renderer)
        track = next
        if next != nil, !hasVideo {
            renderer.expectFirstFrame { [weak self] in
                Task { @MainActor in self?.videoStarted() }
            }
        }
        next?.add(videoRenderer: renderer)
    }

    /// The few words of her arrival, over her dimmed still, until her video takes the window.
    func arriving(_ words: String?) {
        guard !hasVideo else { return }
        window.overlay.show(words)
    }

    private func videoStarted() {
        guard !hasVideo else { return }
        hasVideo = true
        window.overlay.show(nil)
        Log.line("live window: her video is in")
    }

    /// Floats her window now, from her picture on the stage; the app must be on screen.
    func start() {
        controller?.startPictureInPicture()
    }

    /// Back on her screen: the window gives her back to the stage.
    func close() {
        guard isActive else { return }
        controller?.stopPictureInPicture()
    }

    /// The conversation is over: the window closes and stops taking her frames.
    func end() {
        controller?.canStartPictureInPictureAutomaticallyFromInline = false
        controller?.stopPictureInPicture()
        follow(nil)
    }

    func pictureInPictureControllerWillStartPictureInPicture(_ controller: AVPictureInPictureController) {
        changed(true)
    }

    func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
        changed(false)
    }

    func pictureInPictureController(_ controller: AVPictureInPictureController, failedToStartPictureInPictureWithError error: any Error) {
        Log.line("live window didn't start: \(error.localizedDescription)")
        changed(false)
    }

    func pictureInPictureController(_ controller: AVPictureInPictureController,
                                    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void) {
        completionHandler(true)
    }

    private func changed(_ active: Bool) {
        guard active != isActive else { return }
        isActive = active
        renderer.setActive(active)
        Log.line("live window \(active ? "up" : "down")")
    }
}

/// The window's content: one sample-buffer layer, filling it, and her arrival over it.
final class PiPWindowController: AVPictureInPictureVideoCallViewController {
    private let sampleLayer: AVSampleBufferDisplayLayer
    let overlay = ArrivingOverlay()

    init(layer: AVSampleBufferDisplayLayer) {
        sampleLayer = layer
        super.init(nibName: nil, bundle: nil)
        preferredContentSize = PictureInPicture.size
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        sampleLayer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(sampleLayer)
        view.addSubview(overlay)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        sampleLayer.frame = view.bounds
        overlay.frame = view.bounds
    }
}

/// Her window while she's on her way: her still a little dimmed, and the stage's
/// arriving pill (three pulsing dots and a few words) at its foot. Sized from the
/// window, which people resize. Core Animation runs the dots, so they keep going
/// with the app behind.
final class ArrivingOverlay: UIView {
    private let scrim = UIView()
    private let pill = UIView()
    private let label = UILabel()
    private let dots = (0..<3).map { _ in CALayer() }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        scrim.backgroundColor = UIColor.black.withAlphaComponent(0.3)
        addSubview(scrim)
        pill.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        addSubview(pill)
        label.textColor = UIColor.white.withAlphaComponent(0.92)
        label.adjustsFontSizeToFitWidth = true
        label.minimumScaleFactor = 0.7
        pill.addSubview(label)
        for dot in dots {
            dot.backgroundColor = UIColor.white.cgColor
            pill.layer.addSublayer(dot)
        }
        pulse()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        pulse()
    }

    /// The dots light in turn, as the stage's do.
    private func pulse() {
        let start = CACurrentMediaTime()
        for (index, dot) in dots.enumerated() where dot.animation(forKey: "pulse") == nil {
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = 0.3
            fade.toValue = 1
            fade.duration = 0.45
            fade.autoreverses = true
            fade.repeatCount = .infinity
            fade.beginTime = start + Double(index) * 0.15
            fade.isRemovedOnCompletion = false
            dot.add(fade, forKey: "pulse")
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        scrim.frame = bounds
        let side = min(bounds.width, bounds.height)
        let size = max(10, side * 0.075)
        label.font = .systemFont(ofSize: size, weight: .medium)
        let dot = size * 0.36, gap = size * 0.3, inset = size * 0.9, space = size * 0.6
        let dotsWidth = dot * 3 + gap * 2
        let height = size * 2.2
        let room = max(0, bounds.width - side * 0.12 - inset * 2 - dotsWidth - space)
        let labelWidth = min(ceil(label.intrinsicContentSize.width), room)
        let width = inset * 2 + dotsWidth + space + labelWidth
        pill.frame = CGRect(x: (bounds.width - width) / 2, y: bounds.height - height - side * 0.07, width: width, height: height)
        pill.layer.cornerRadius = height / 2
        for (index, layer) in dots.enumerated() {
            layer.frame = CGRect(x: inset + CGFloat(index) * (dot + gap), y: (height - dot) / 2, width: dot, height: dot)
            layer.cornerRadius = dot / 2
        }
        label.frame = CGRect(x: inset + dotsWidth + space, y: 0, width: labelWidth, height: height)
    }

    /// Shows `words`, or fades away when they're nil.
    func show(_ words: String?) {
        if let words, words != label.text {
            label.text = words
            setNeedsLayout()
        }
        UIView.animate(withDuration: words == nil ? 0.45 : 0.25) {
            self.alpha = words == nil ? 0 : 1
        }
    }
}

/// Her frames into the window, on LiveKit's render queue. While the window is
/// down it keeps the layer fed with a frame a second, so it never opens empty.
nonisolated final class PiPRenderer: NSObject, VideoRenderer, @unchecked Sendable {
    /// The layer's renderer, taken on the main actor; frames go to it from LiveKit's queue.
    private let output: AVSampleBufferVideoRenderer
    private let lock = NSLock()
    private var active = false
    private var lastPush = Date.distantPast
    /// Called once, from LiveKit's queue, when the next frame of a newly followed track is shown.
    private var onFirstFrame: (@Sendable () -> Void)?

    @MainActor
    init(layer: AVSampleBufferDisplayLayer) {
        output = layer.sampleBufferRenderer
        super.init()
    }

    func setActive(_ on: Bool) {
        lock.withLock { active = on }
    }

    /// `handler` runs once, when a frame of her video is next shown.
    func expectFirstFrame(_ handler: @escaping @Sendable () -> Void) {
        lock.withLock {
            onFirstFrame = handler
            // Her first frame is shown at once, whether or not the window is up.
            lastPush = .distantPast
        }
    }

    // The room streams her whole picture whatever its renderers say: it runs without adaptive stream.
    @MainActor var isAdaptiveStreamEnabled: Bool { false }
    @MainActor var adaptiveStreamSize: CGSize { .zero }

    func render(frame: VideoFrame) {
        let due = lock.withLock { () -> Bool in
            let now = active || Date.now.timeIntervalSince(lastPush) >= 1
            if now { lastPush = .now }
            return now
        }
        guard due, let buffer = frame.toCVPixelBuffer(), let sample = Self.sample(buffer) else { return }
        if output.status == .failed { output.flush() }
        output.enqueue(sample)
        let first = lock.withLock { () -> (@Sendable () -> Void)? in
            defer { onFirstFrame = nil }
            return onFirstFrame
        }
        first?()
    }

    /// A still of her, shown until her video's frames take over.
    func show(_ image: CGImage) {
        guard let buffer = Self.pixels(image), let sample = Self.sample(buffer) else { return }
        if output.status == .failed { output.flush() }
        output.enqueue(sample)
    }

    /// The image drawn into a pixel buffer the layer can show.
    private static func pixels(_ image: CGImage) -> CVPixelBuffer? {
        let attributes = [
            kCVPixelBufferCGImageCompatibilityKey: true,
            kCVPixelBufferCGBitmapContextCompatibilityKey: true,
            kCVPixelBufferIOSurfacePropertiesKey: [String: Any](),
        ] as CFDictionary
        var buffer: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, image.width, image.height, kCVPixelFormatType_32BGRA, attributes, &buffer) == kCVReturnSuccess,
              let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        guard let context = CGContext(
            data: CVPixelBufferGetBaseAddress(buffer), width: image.width, height: image.height, bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ) else { return nil }
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        return buffer
    }

    /// The pixel buffer as a sample to show at once.
    static func sample(_ buffer: CVPixelBuffer) -> CMSampleBuffer? {
        var format: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: buffer, formatDescriptionOut: &format)
        guard let format else { return nil }
        var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: buffer, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample)
        guard let sample else { return nil }
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true), CFArrayGetCount(attachments) > 0 {
            let first = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(first, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(), Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        return sample
    }
}

/// A plain view under her picture on the stage, handed to picture-in-picture as
/// the place its window comes from.
struct PiPAnchor: UIViewRepresentable {
    let pip: PictureInPicture

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        view.backgroundColor = .clear
        pip.attach(to: view)
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        pip.attach(to: view)
    }
}
