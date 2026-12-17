import Contacts
import ContactsUI
import CoreLocation
import MapKit
import MessageUI
import PhotosUI
import SwiftUI

// MARK: Contact

/// One of their contacts, from the system's own picker.
struct ContactInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var picking = false

    var body: some View {
        PrimaryButton(title: "Choose a contact", symbol: "person.crop.circle") { picking = true }
            .background(ContactPickerPresenter(isPresented: $picking) { contact in
                if let contact { answer(.contact(PeopleTools.pick(contact))) }
            })
    }
}

/// Presents the system contact picker from a hidden controller: it must be
/// presented itself, never placed inside a sheet.
struct ContactPickerPresenter: UIViewControllerRepresentable {
    @Binding var isPresented: Bool
    let picked: (CNContact?) -> Void

    func makeUIViewController(context: Context) -> UIViewController { UIViewController() }

    func updateUIViewController(_ host: UIViewController, context: Context) {
        context.coordinator.parent = self
        guard isPresented, host.presentedViewController == nil else { return }
        let picker = CNContactPickerViewController()
        picker.delegate = context.coordinator
        host.present(picker, animated: true)
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    final class Coordinator: NSObject, CNContactPickerDelegate {
        var parent: ContactPickerPresenter

        init(parent: ContactPickerPresenter) {
            self.parent = parent
        }

        func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
            parent.isPresented = false
            parent.picked(contact)
        }

        func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
            parent.isPresented = false
            parent.picked(nil)
        }
    }
}

// MARK: Photo

/// A photo they take or pick, shown back before it goes to her.
struct PhotoInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var item: PhotosPickerItem?
    @State private var image: UIImage?
    @State private var camera = false

    var body: some View {
        VStack(spacing: 12) {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .frame(maxWidth: .infinity)
                    .frame(height: 210)
                    .clipShape(.rect(cornerRadius: 22))
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
                HStack(spacing: 10) {
                    SecondaryButton(title: "Another") { withAnimation(Motion.settle) { self.image = nil; item = nil } }
                    PrimaryButton(title: "Show Mira", symbol: "eye") {
                        if let jpeg = PictureTool.jpeg(image) { answer(.photo(jpeg)) }
                    }
                }
            } else {
                HStack(spacing: 10) {
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        SecondaryButton(title: "Camera", symbol: "camera") { camera = true }
                    }
                    PhotosPicker(selection: $item, matching: .images, photoLibrary: .shared()) {
                        HStack(spacing: 8) {
                            Image(systemName: "photo.on.rectangle")
                            Text("Photos")
                        }
                        .font(Face.ui(17, .semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 56)
                        .background(Color.black, in: .capsule)
                    }
                }
            }
        }
        .onChange(of: item) { _, picked in
            guard let picked else { return }
            Task {
                if let data = try? await picked.loadTransferable(type: Data.self), let loaded = UIImage(data: data) {
                    withAnimation(Motion.rise) { image = loaded }
                }
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker { taken in
                camera = false
                if let taken { withAnimation(Motion.rise) { image = taken } }
            }
            .ignoresSafeArea()
        }
    }

}

/// The camera, for one photo.
struct CameraPicker: UIViewControllerRepresentable {
    let taken: (UIImage?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(taken: taken) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let taken: (UIImage?) -> Void

        init(taken: @escaping (UIImage?) -> Void) {
            self.taken = taken
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            taken(info[.originalImage] as? UIImage)
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            taken(nil)
        }
    }
}

// MARK: Location

/// Where they are, on a small map, shared at a tap.
struct LocationInput: View {
    let request: InputRequest
    let answer: (InputAnswer) -> Void
    @State private var spot: CLLocation?
    @State private var place: String?
    @State private var problem: String?
    @State private var camera: MapCameraPosition = .automatic

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                Map(position: $camera, interactionModes: []) {
                    if let spot {
                        Annotation("", coordinate: spot.coordinate) {
                            Circle()
                                .fill(Palette.listening)
                                .frame(width: 18, height: 18)
                                .overlay(Circle().stroke(.white, lineWidth: 3))
                                .shadow(color: Brand.blueBright.opacity(0.8), radius: 8)
                        }
                    }
                }
                .mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll))
                .environment(\.colorScheme, .light)
                if spot == nil, problem == nil {
                    ProgressView().tint(Palette.ink)
                }
            }
            .frame(height: 150)
            .clipShape(.rect(cornerRadius: 22))
            if let place {
                Label(place, systemImage: "location.fill")
                    .font(Face.ui(15, .medium))
                    .foregroundStyle(Palette.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let problem {
                Text(problem)
                    .font(Face.ui(15))
                    .foregroundStyle(Brand.amber)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            PrimaryButton(title: "Share my location", symbol: "location.fill", enabled: spot != nil) {
                guard let spot else { return }
                answer(.location(LocationPick(latitude: spot.coordinate.latitude, longitude: spot.coordinate.longitude, place: place)))
            }
        }
        .task {
            do {
                let found = try await Whereabouts.shared.current()
                withAnimation(Motion.settle) {
                    spot = found
                    camera = .region(MKCoordinateRegion(center: found.coordinate, latitudinalMeters: 900, longitudinalMeters: 900))
                }
                place = await Whereabouts.shared.name(found)
            } catch {
                problem = Whereabouts.explain(error).replacingOccurrences(of: "The person hasn't", with: "You haven't")
            }
        }
    }
}

// MARK: Messages

/// The system's message sheet, ready to send; the person sends it.
struct MessageComposer: UIViewControllerRepresentable {
    let draft: MessageDraft
    let done: (MessageOutcome) -> Void

    func makeUIViewController(context: Context) -> MFMessageComposeViewController {
        let composer = MFMessageComposeViewController()
        composer.recipients = [draft.to]
        composer.body = draft.body
        composer.messageComposeDelegate = context.coordinator
        return composer
    }

    func updateUIViewController(_ composer: MFMessageComposeViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    final class Coordinator: NSObject, MFMessageComposeViewControllerDelegate {
        let done: (MessageOutcome) -> Void

        init(done: @escaping (MessageOutcome) -> Void) {
            self.done = done
        }

        func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
            switch result {
            case .sent: done(.sent)
            case .cancelled: done(.cancelled)
            default: done(.failed)
            }
        }
    }
}
