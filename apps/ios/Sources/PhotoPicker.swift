import PhotosUI
import UIKit

/// Native photo picking for apps (bridge `photos.pick`): the system photo picker (no library permission needed; it
/// only hands over what the person chooses) or the camera. Photos are resized and re-encoded as JPEG before they go
/// to the app, which keeps the bridge message small and strips location metadata.
@MainActor
final class PhotoPicker: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    struct Photo { let name: String; let width: Int; let height: Int; let base64: String }

    private var done: (([Photo]) -> Void)?
    private var maxDimension: CGFloat = 2048
    private static var current: PhotoPicker? // keeps the delegate alive while the picker is up

    static func pick(camera: Bool, multiple: Bool, maxDimension: Int, done: @escaping ([Photo]) -> Void) {
        guard let presenter = topViewController() else { return done([]) }
        let picker = PhotoPicker()
        picker.done = done
        picker.maxDimension = CGFloat(maxDimension)
        current = picker
        if camera {
            guard UIImagePickerController.isSourceTypeAvailable(.camera) else { return picker.finish([]) }
            let ui = UIImagePickerController()
            ui.sourceType = .camera
            ui.delegate = picker
            presenter.present(ui, animated: true)
        } else {
            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = multiple ? 10 : 1
            let ui = PHPickerViewController(configuration: config)
            ui.delegate = picker
            presenter.present(ui, animated: true)
        }
    }

    private func finish(_ photos: [Photo]) {
        done?(photos)
        done = nil
        Self.current = nil
    }

    private func encode(_ image: UIImage, name: String) -> Photo? {
        let scale = min(1, maxDimension / max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        guard let data = resized.jpegData(compressionQuality: 0.85) else { return nil }
        return Photo(name: name, width: Int(size.width), height: Int(size.height), base64: data.base64EncodedString())
    }

    nonisolated func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        Task { @MainActor in
            picker.dismiss(animated: true)
            var photos: [Photo] = []
            for (i, result) in results.enumerated() where result.itemProvider.canLoadObject(ofClass: UIImage.self) {
                let image: UIImage? = await withCheckedContinuation { c in
                    result.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in c.resume(returning: object as? UIImage) }
                }
                if let image, let photo = self.encode(image, name: "photo-\(i + 1).jpg") { photos.append(photo) }
            }
            self.finish(photos)
        }
    }

    nonisolated func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        let image = info[.originalImage] as? UIImage
        Task { @MainActor in
            picker.dismiss(animated: true)
            self.finish(image.flatMap { self.encode($0, name: "camera.jpg") }.map { [$0] } ?? [])
        }
    }

    nonisolated func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        Task { @MainActor in
            picker.dismiss(animated: true)
            self.finish([])
        }
    }

    private static func topViewController() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        var top = window?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}
