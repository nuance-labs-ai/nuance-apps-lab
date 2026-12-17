import PhotosUI
import SwiftUI

/// The call bar's plus: a photo from the library or the camera, or a file,
/// handed to her to look at.
struct AttachButton: View {
    @Environment(AppModel.self) private var app
    @State private var choosingPhoto = false
    @State private var photo: PhotosPickerItem?
    @State private var takingPhoto = false
    @State private var choosingFile = false

    var body: some View {
        Menu {
            Button("Photo Library", systemImage: "photo.on.rectangle") { choosingPhoto = true }
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("Take Photo", systemImage: "camera") { takingPhoto = true }
            }
            Button("Choose File", systemImage: "doc") { choosingFile = true }
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(Palette.ink)
                .frame(width: 48, height: 60)
                .contentShape(.rect)
        }
        .accessibilityLabel("Show Mira a photo or a file")
        .photosPicker(isPresented: $choosingPhoto, selection: $photo, matching: .images, photoLibrary: .shared())
        .onChange(of: photo) { _, picked in
            guard let picked else { return }
            photo = nil
            Task {
                guard let data = try? await picked.loadTransferable(type: Data.self), let image = UIImage(data: data),
                      let shared = Shared.photo(image) else {
                    app.problem = "That photo couldn't be opened."
                    return
                }
                app.share(shared)
            }
        }
        .fullScreenCover(isPresented: $takingPhoto) {
            CameraPicker { taken in
                takingPhoto = false
                if let taken, let shared = Shared.photo(taken) { app.share(shared) }
            }
            .ignoresSafeArea()
        }
        .fileImporter(isPresented: $choosingFile, allowedContentTypes: Shared.readable) { result in
            guard case .success(let url) = result else { return }
            Task { await app.share(file: url) }
        }
    }
}
