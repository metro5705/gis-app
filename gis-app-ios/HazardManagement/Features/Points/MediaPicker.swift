import Combine
import Foundation
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

enum MediaValidationError: Error, Equatable, LocalizedError {
    case fileTooLarge(maxMB: Int)
    case stageLimitReached(maxCount: Int)

    var errorDescription: String? {
        switch self {
        case let .fileTooLarge(maxMB):
            return "文件不能超过 \(maxMB) MB"
        case let .stageLimitReached(maxCount):
            return "该阶段最多上传 \(maxCount) 个文件"
        }
    }
}

enum MediaValidator {
    static func validate(
        _ payload: MediaPayload,
        stage: MediaStage,
        existingCount: Int,
        limits: BootstrapLimits
    ) -> MediaValidationError? {
        let maxCount = limits.limit(for: stage)
        if existingCount >= maxCount {
            return .stageLimitReached(maxCount: maxCount)
        }
        let maxMB = payload.isVideo ? limits.videoMB : limits.imageMB
        if payload.data.count > maxMB * 1_024 * 1_024 {
            return .fileTooLarge(maxMB: maxMB)
        }
        return nil
    }
}

enum UploadState: Equatable {
    case pending
    case uploading
    case succeeded
    case failed(String)
}

struct UploadItem: Identifiable, Equatable {
    let id: UUID
    let payload: MediaPayload
    let pointID: String
    let stage: MediaStage
    var state: UploadState
}

enum MediaPayloadPreparer {
    static func preparedImageData(
        _ data: Data,
        type: UTType,
        compressesImages: Bool
    ) -> (data: Data, mimeType: String) {
        guard compressesImages, type.conforms(to: .image), let image = UIImage(data: data) else {
            return (
                data,
                type.preferredMIMEType ?? (type.conforms(to: .movie) ? "video/quicktime" : "image/jpeg")
            )
        }

        let maxDimension: CGFloat = 1_600
        let longestSide = max(image.size.width, image.size.height)
        let targetImage: UIImage
        if longestSide > maxDimension {
            let scale = maxDimension / longestSide
            let targetSize = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            let renderer = UIGraphicsImageRenderer(size: targetSize)
            targetImage = renderer.image { _ in
                image.draw(in: CGRect(origin: .zero, size: targetSize))
            }
        } else {
            targetImage = image
        }

        return (
            targetImage.jpegData(compressionQuality: 0.82) ?? data,
            "image/jpeg"
        )
    }
}

@MainActor
final class MediaUploadQueue: ObservableObject {
    typealias Uploader = @MainActor (String, MediaStage, MediaPayload) async throws -> PointMedia

    @Published private(set) var items: [UploadItem] = []
    private let uploader: Uploader

    init(uploader: @escaping Uploader) {
        self.uploader = uploader
    }

    convenience init(api: any APIProviding, mode: ViewMode) {
        self.init { pointID, stage, payload in
            try await api.uploadMedia(
                pointID: pointID,
                stage: stage,
                payload: payload,
                mode: mode
            )
        }
    }

    func upload(_ payloads: [MediaPayload], pointID: String, stage: MediaStage) async {
        let newItems = payloads.map {
            UploadItem(id: $0.id, payload: $0, pointID: pointID, stage: stage, state: .pending)
        }
        items.append(contentsOf: newItems)
        await process(ids: newItems.map(\.id))
    }

    func retryFailed() async {
        let ids = items.filter {
            if case .failed = $0.state { return true }
            return false
        }.map(\.id)
        for id in ids {
            if let index = items.firstIndex(where: { $0.id == id }) {
                items[index].state = .pending
            }
        }
        await process(ids: ids)
    }

    private func process(ids: [UUID]) async {
        for id in ids {
            guard let index = items.firstIndex(where: { $0.id == id }) else { continue }
            items[index].state = .uploading
            let item = items[index]
            do {
                _ = try await uploader(item.pointID, item.stage, item.payload)
                if let completedIndex = items.firstIndex(where: { $0.id == id }) {
                    items[completedIndex].state = .succeeded
                }
            } catch {
                if let failedIndex = items.firstIndex(where: { $0.id == id }) {
                    items[failedIndex].state = .failed(error.localizedDescription)
                }
            }
        }
    }
}

struct MediaPicker: View {
    let title: String
    let allowsVideos: Bool
    let maxSelectionCount: Int
    let showsLibrary: Bool
    let showsCamera: Bool
    let cameraTitle: String
    let compressesImages: Bool
    let onPicked: ([MediaPayload]) -> Void

    @State private var libraryItems: [PhotosPickerItem] = []
    @State private var isPresentingCamera = false
    @State private var errorMessage: String?

    init(
        title: String = "选择媒体",
        allowsVideos: Bool = true,
        maxSelectionCount: Int = 1,
        showsLibrary: Bool = true,
        showsCamera: Bool = true,
        cameraTitle: String = "拍摄",
        compressesImages: Bool = false,
        onPicked: @escaping ([MediaPayload]) -> Void
    ) {
        self.title = title
        self.allowsVideos = allowsVideos
        self.maxSelectionCount = max(1, maxSelectionCount)
        self.showsLibrary = showsLibrary
        self.showsCamera = showsCamera
        self.cameraTitle = cameraTitle
        self.compressesImages = compressesImages
        self.onPicked = onPicked
    }

    var body: some View {
        HStack(spacing: 18) {
            if showsLibrary {
                PhotosPicker(
                    selection: $libraryItems,
                    maxSelectionCount: maxSelectionCount,
                    matching: allowsVideos ? .any(of: [.images, .videos]) : .images
                ) {
                    Label(title, systemImage: "photo.on.rectangle")
                }
            }

            if showsCamera {
                Button {
                    isPresentingCamera = true
                } label: {
                    Label(cameraTitle, systemImage: "camera")
                }
                .disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
            }
        }
        .onChange(of: libraryItems) {
            Task { await loadLibraryItems() }
        }
        .sheet(isPresented: $isPresentingCamera) {
            CameraPicker(
                allowsVideos: allowsVideos,
                compressesImages: compressesImages,
                onPicked: { onPicked([$0]) },
                onFailure: { errorMessage = $0.localizedDescription }
            )
            .ignoresSafeArea()
        }
        .alert("无法读取媒体", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("好", role: .cancel) {}
        } message: {
            Text(errorMessage ?? "未知错误")
        }
    }

    private func loadLibraryItems() async {
        let selected = libraryItems
        libraryItems = []
        var payloads: [MediaPayload] = []
        do {
            for item in selected {
                let type = item.supportedContentTypes.first(where: {
                    $0.conforms(to: .image) || $0.conforms(to: .movie)
                }) ?? .jpeg
                guard let data = try await item.loadTransferable(type: Data.self) else { continue }
                let prepared = MediaPayloadPreparer.preparedImageData(
                    data,
                    type: type,
                    compressesImages: compressesImages
                )
                let extensionName = prepared.mimeType == "image/jpeg"
                    ? "jpg"
                    : type.preferredFilenameExtension ?? (type.conforms(to: .movie) ? "mov" : "jpg")
                payloads.append(MediaPayload(
                    id: UUID(),
                    data: prepared.data,
                    filename: "media-\(UUID().uuidString).\(extensionName)",
                    mimeType: prepared.mimeType
                ))
            }
            if !payloads.isEmpty { onPicked(payloads) }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct CameraPicker: UIViewControllerRepresentable {
    let allowsVideos: Bool
    let compressesImages: Bool
    let onPicked: (MediaPayload) -> Void
    let onFailure: (Error) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.mediaTypes = allowsVideos
            ? [UTType.image.identifier, UTType.movie.identifier]
            : [UTType.image.identifier]
        picker.videoQuality = .typeMedium
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate {
        private let parent: CameraPicker

        init(parent: CameraPicker) {
            self.parent = parent
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            picker.dismiss(animated: true)
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            defer { picker.dismiss(animated: true) }
            do {
                if let image = info[.originalImage] as? UIImage,
                   let data = image.jpegData(compressionQuality: 0.85) {
                    let prepared = MediaPayloadPreparer.preparedImageData(
                        data,
                        type: .jpeg,
                        compressesImages: parent.compressesImages
                    )
                    parent.onPicked(MediaPayload(
                        id: UUID(),
                        data: prepared.data,
                        filename: "camera-\(UUID().uuidString).jpg",
                        mimeType: prepared.mimeType
                    ))
                    return
                }
                if let url = info[.mediaURL] as? URL {
                    let data = try Data(contentsOf: url)
                    let type = UTType(filenameExtension: url.pathExtension) ?? .quickTimeMovie
                    parent.onPicked(MediaPayload(
                        id: UUID(),
                        data: data,
                        filename: "camera-\(UUID().uuidString).\(url.pathExtension.isEmpty ? "mov" : url.pathExtension)",
                        mimeType: type.preferredMIMEType ?? "video/quicktime"
                    ))
                    return
                }
                throw CocoaError(.fileReadUnknown)
            } catch {
                parent.onFailure(error)
            }
        }
    }
}

extension MediaPayload {
    var isVideo: Bool {
        mimeType.lowercased().hasPrefix("video/") ||
            ["mp4", "webm", "mov", "avi", "mkv"]
                .contains((filename as NSString).pathExtension.lowercased())
    }
}

extension BootstrapLimits {
    static let fallback = BootstrapLimits(
        imageMB: 20,
        videoMB: 50,
        mediaStageCounts: ["before": 3, "after": 3, "acceptance": 9]
    )
}
