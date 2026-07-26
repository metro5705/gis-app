import AVKit
import CoreGraphics
import Foundation
import SwiftUI
import UIKit

struct GCJCoordinate: Equatable {
    let lng: Double
    let lat: Double
}

enum AMapNavigation {
    private static let pi = Double.pi
    private static let a = 6_378_245.0
    private static let ee = 0.00669342162296594323

    static func url(for point: PointDTO) -> URL? {
        guard point.lng.isFinite, point.lat.isFinite else { return nil }
        let converted = wgs84ToGCJ02(lng: point.lng, lat: point.lat)
        var components = URLComponents()
        components.scheme = "iosamap"
        components.host = "navi"
        components.queryItems = [
            URLQueryItem(name: "sourceApplication", value: "HazardManagement"),
            URLQueryItem(name: "poiname", value: point.name),
            URLQueryItem(name: "lat", value: String(format: "%.6f", converted.lat)),
            URLQueryItem(name: "lon", value: String(format: "%.6f", converted.lng)),
            URLQueryItem(name: "dev", value: "0"),
            URLQueryItem(name: "style", value: "2")
        ]
        return components.url
    }

    static func appleMapsURL(for point: PointDTO) -> URL? {
        guard point.lng.isFinite, point.lat.isFinite else { return nil }
        let converted = wgs84ToGCJ02(lng: point.lng, lat: point.lat)
        var components = URLComponents()
        components.scheme = "http"
        components.host = "maps.apple.com"
        components.queryItems = [
            URLQueryItem(name: "daddr", value: String(format: "%.6f,%.6f", converted.lat, converted.lng)),
            URLQueryItem(name: "dirflg", value: "d")
        ]
        return components.url
    }

    static func wgs84ToGCJ02(lng: Double, lat: Double) -> GCJCoordinate {
        guard !outOfChina(lng: lng, lat: lat) else {
            return GCJCoordinate(lng: lng, lat: lat)
        }

        var dLat = transformLat(lng - 105.0, lat - 35.0)
        var dLng = transformLng(lng - 105.0, lat - 35.0)
        let radLat = lat / 180.0 * pi
        var magic = sin(radLat)
        magic = 1 - ee * magic * magic
        let sqrtMagic = sqrt(magic)
        dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * pi)
        dLng = (dLng * 180.0) / (a / sqrtMagic * cos(radLat) * pi)
        return GCJCoordinate(lng: lng + dLng, lat: lat + dLat)
    }

    private static func outOfChina(lng: Double, lat: Double) -> Bool {
        lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
    }

    private static func transformLat(_ x: Double, _ y: Double) -> Double {
        var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x))
        ret += (20.0 * sin(6.0 * x * pi) + 20.0 * sin(2.0 * x * pi)) * 2.0 / 3.0
        ret += (20.0 * sin(y * pi) + 40.0 * sin(y / 3.0 * pi)) * 2.0 / 3.0
        ret += (160.0 * sin(y / 12.0 * pi) + 320.0 * sin(y * pi / 30.0)) * 2.0 / 3.0
        return ret
    }

    private static func transformLng(_ x: Double, _ y: Double) -> Double {
        var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x))
        ret += (20.0 * sin(6.0 * x * pi) + 20.0 * sin(2.0 * x * pi)) * 2.0 / 3.0
        ret += (20.0 * sin(x * pi) + 40.0 * sin(x / 3.0 * pi)) * 2.0 / 3.0
        ret += (150.0 * sin(x / 12.0 * pi) + 300.0 * sin(x / 30.0 * pi)) * 2.0 / 3.0
        return ret
    }
}

struct MediaURLBuilder {
    let baseURL: URL

    func url(filename: String) -> URL? {
        let value = filename.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty,
              !value.contains("/"),
              !value.contains("\\"),
              value != ".",
              value != "..",
              !value.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
            return nil
        }
        if let decoded = value.removingPercentEncoding,
           decoded.contains("/") || decoded.contains("\\") || decoded == "." || decoded == ".." {
            return nil
        }

        let url = baseURL
            .appendingPathComponent("uploads", isDirectory: true)
            .appendingPathComponent(value, isDirectory: false)
        guard url.scheme == baseURL.scheme,
              url.host == baseURL.host,
              url.port == baseURL.port else {
            return nil
        }
        return url
    }
}

struct MediaPreviewItem: Identifiable, Equatable {
    let id: String
    let url: URL
    let isVideo: Bool
}

struct MediaPreviewSession: Identifiable, Equatable {
    let id: String
    let items: [MediaPreviewItem]
    let selectedID: String
}

struct PointDetailSheet: View {
    let pointID: String
    @ObservedObject var points: PointsStore
    @ObservedObject var session: SessionStore
    let baseURL: URL?

    @Environment(\.dismiss) private var dismiss
    @State private var point: PointDTO?
    @State private var errorMessage: String?
    @State private var isLoading = true
    @State private var isEditing = false
    @State private var isConfirmingDelete = false
    @State private var operationError: String?
    @State private var mediaToDelete: PointMedia?
    @State private var previewSession: MediaPreviewSession?
    @StateObject private var uploadQueue: MediaUploadQueue

    init(
        pointID: String,
        points: PointsStore,
        session: SessionStore,
        baseURL: URL?
    ) {
        self.pointID = pointID
        _points = ObservedObject(wrappedValue: points)
        _session = ObservedObject(wrappedValue: session)
        self.baseURL = baseURL
        _uploadQueue = StateObject(wrappedValue: MediaUploadQueue { [weak points] pointID, stage, payload in
            guard let points else { throw APIError.server("点位状态已释放") }
            return try await points.uploadMedia(pointID: pointID, stage: stage, payload: payload)
        })
    }

    var body: some View {
        NavigationStack {
            Group {
                if let point {
                    detail(point)
                } else if isLoading {
                    ProgressView("正在加载点位…")
                } else {
                    ContentUnavailableView {
                        Label("无法加载点位", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text(errorMessage ?? "请稍后重试")
                    } actions: {
                        Button("重试") {
                            Task { await load() }
                        }
                    }
                }
            }
            .navigationTitle(point?.name ?? "点位详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if let point, session.canEditOrDelete(in: points.mode) {
                    ToolbarItem(placement: .topBarLeading) {
                        Menu {
                            Button {
                                isEditing = true
                            } label: {
                                Label("编辑点位", systemImage: "pencil")
                            }
                            Button("删除点位", role: .destructive) {
                                isConfirmingDelete = true
                            }
                        } label: {
                            Label("点位操作", systemImage: "ellipsis.circle")
                        }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .task(id: pointID) {
            await load()
        }
        .sheet(isPresented: $isEditing) {
            if let point {
                PointFormView(
                    existingPoint: point,
                    mode: points.mode,
                    points: points,
                    session: session,
                    onSaved: { Task { await load() } }
                )
            }
        }
        .fullScreenCover(item: $previewSession) { session in
            FullScreenMediaPreview(session: session) {
                previewSession = nil
            }
        }
        .confirmationDialog(
            "确认删除这个点位？",
            isPresented: $isConfirmingDelete,
            titleVisibility: .visible
        ) {
            Button("删除点位", role: .destructive) {
                Task { await deletePoint() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("点位及其媒体关联将被删除，此操作无法撤销。")
        }
        .confirmationDialog(
            "确认删除这个媒体文件？",
            isPresented: Binding(
                get: { mediaToDelete != nil },
                set: { if !$0 { mediaToDelete = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("删除媒体", role: .destructive) {
                if let media = mediaToDelete {
                    Task { await deleteMedia(media) }
                }
            }
            Button("取消", role: .cancel) { mediaToDelete = nil }
        }
        .alert("操作失败", isPresented: Binding(
            get: { operationError != nil },
            set: { if !$0 { operationError = nil } }
        )) {
            Button("好", role: .cancel) {}
        } message: {
            Text(operationError ?? "未知错误")
        }
    }

    private func detail(_ point: PointDTO) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                VStack(alignment: .leading, spacing: 10) {
                    detailRow("状态", value: point.statusLabel(
                        mode: points.mode,
                        statuses: points.bootstrap?.statuses ?? .fallback
                    ))
                    if points.mode == .construction {
                        detailRow("派单", value: points.urgencyLabel(for: point.urgency))
                    }
                    detailRow("坐标", value: String(format: "%.6f, %.6f", point.lat, point.lng))
                    if !point.region.isEmpty { detailRow("区域", value: point.region) }
                    if !point.reporter.isEmpty { detailRow("上报人", value: point.reporter) }
                    if !point.remark.isEmpty { detailRow("备注", value: point.remark) }
                }
                .padding()
                .background(.secondary.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))

                if let url = AMapNavigation.url(for: point), UIApplication.shared.canOpenURL(url) {
                    Button {
                        UIApplication.shared.open(url)
                    } label: {
                        Label("高德地图导航", systemImage: "location.north.line")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                } else if let appleURL = AMapNavigation.appleMapsURL(for: point) {
                    Button {
                        UIApplication.shared.open(appleURL)
                    } label: {
                        Label("苹果地图导航", systemImage: "location.north.line")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                }

                uploadStatusSection
                mediaSection("整治前", media: point.beforeImages, stage: .before)
                mediaSection("整治后", media: point.afterImages, stage: .after)
                mediaSection("验收", media: point.acceptanceImages, stage: .acceptance)
            }
            .padding()
        }
    }

    private func detailRow(_ title: String, value: String) -> some View {
        HStack(alignment: .top) {
            Text(title)
                .foregroundStyle(.secondary)
                .frame(width: 58, alignment: .leading)
            Text(value)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.subheadline)
    }

    @ViewBuilder
    private func mediaSection(_ title: String, media: [PointMedia], stage: MediaStage) -> some View {
        let permissionMode: ViewMode = stage == .acceptance ? .acceptance : points.mode
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(title)
                    .font(.headline)
                Spacer()
                Text("\(media.count)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if session.canCreate(in: permissionMode) {
                let limit = (points.bootstrap?.limits ?? .fallback).limit(for: stage)
                if media.count < limit {
                    MediaPicker(
                        title: "添加媒体",
                        allowsVideos: true,
                        maxSelectionCount: max(1, limit - media.count)
                    ) { payloads in
                        Task { await upload(payloads, stage: stage, existingCount: media.count) }
                    }
                } else {
                    Text("已达到本阶段上限（\(limit) 个）")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            if media.isEmpty {
                Text("暂无媒体")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, minHeight: 64)
                    .background(.secondary.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(spacing: 10) {
                        ForEach(media) { item in
                            MediaCard(
                                media: item,
                                baseURL: baseURL,
                                canDelete: session.canEditOrDelete(in: permissionMode),
                                onPreview: { previewSession = previewSession(items: media, selected: item) },
                                onDelete: { mediaToDelete = item }
                            )
                        }
                    }
                }
            }
        }
    }

    private func previewSession(items media: [PointMedia], selected: PointMedia) -> MediaPreviewSession? {
        guard let baseURL else { return nil }
        let builder = MediaURLBuilder(baseURL: baseURL)
        let items = media.compactMap { item -> MediaPreviewItem? in
            guard let url = builder.url(filename: item.filename) else { return nil }
            return MediaPreviewItem(id: item.id, url: url, isVideo: item.isVideo)
        }
        guard !items.isEmpty else { return nil }
        let selectedID = items.contains(where: { $0.id == selected.id }) ? selected.id : items[0].id
        return MediaPreviewSession(
            id: "\(selectedID)-\(items.map(\.id).joined(separator: "-"))",
            items: items,
            selectedID: selectedID
        )
    }

    @ViewBuilder
    private var uploadStatusSection: some View {
        if !uploadQueue.items.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("上传队列")
                        .font(.headline)
                    Spacer()
                    if uploadQueue.items.contains(where: {
                        if case .failed = $0.state { return true }
                        return false
                    }) {
                        Button("重试失败项") {
                            Task {
                                await uploadQueue.retryFailed()
                                await load()
                                await points.refresh()
                            }
                        }
                    }
                }
                ForEach(uploadQueue.items.suffix(5)) { item in
                    HStack {
                        Text(item.payload.filename)
                            .lineLimit(1)
                        Spacer()
                        uploadStateLabel(item.state)
                    }
                    .font(.caption)
                }
            }
            .padding()
            .background(.secondary.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
        }
    }

    private func load() async {
        isLoading = true
        errorMessage = nil
        do {
            point = try await points.loadDetail(id: pointID)
        } catch {
            point = nil
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    private func deletePoint() async {
        do {
            try await points.delete(id: pointID)
            dismiss()
        } catch {
            operationError = error.localizedDescription
        }
    }

    private func upload(
        _ payloads: [MediaPayload],
        stage: MediaStage,
        existingCount: Int
    ) async {
        let limits = points.bootstrap?.limits ?? .fallback
        var accepted: [MediaPayload] = []
        var rejections: [String] = []
        for payload in payloads {
            if let error = MediaValidator.validate(
                payload,
                stage: stage,
                existingCount: existingCount + accepted.count,
                limits: limits
            ) {
                rejections.append("\(payload.filename)：\(error.localizedDescription)")
            } else {
                accepted.append(payload)
            }
        }
        if !rejections.isEmpty {
            operationError = rejections.joined(separator: "\n")
        }
        guard !accepted.isEmpty else { return }
        await uploadQueue.upload(accepted, pointID: pointID, stage: stage)
        await load()
        await points.refresh()
    }

    private func deleteMedia(_ media: PointMedia) async {
        mediaToDelete = nil
        do {
            try await points.deleteMedia(pointID: pointID, mediaID: media.id)
            await load()
            await points.refresh()
        } catch {
            operationError = error.localizedDescription
        }
    }

    @ViewBuilder
    private func uploadStateLabel(_ state: UploadState) -> some View {
        switch state {
        case .pending:
            Text("等待中").foregroundStyle(.secondary)
        case .uploading:
            ProgressView()
        case .succeeded:
            Label("完成", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
        case let .failed(message):
            Label(message, systemImage: "exclamationmark.circle.fill").foregroundStyle(.red)
        }
    }
}

private struct MediaCard: View {
    let media: PointMedia
    let baseURL: URL?
    let canDelete: Bool
    let onPreview: () -> Void
    let onDelete: () -> Void

    private var previewItem: MediaPreviewItem? {
        guard let baseURL,
              let url = MediaURLBuilder(baseURL: baseURL).url(filename: media.filename) else {
            return nil
        }
        return MediaPreviewItem(id: media.id, url: url, isVideo: media.isVideo)
    }

    var body: some View {
        Group {
            if let baseURL, let url = MediaURLBuilder(baseURL: baseURL).url(filename: media.filename) {
                if media.isVideo {
                    RemoteVideoView(url: url)
                        .allowsHitTesting(false)
                } else {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case let .success(image):
                            image.resizable().scaledToFill()
                        case .failure:
                            mediaPlaceholder("图片加载失败")
                        default:
                            ProgressView()
                        }
                    }
                }
            } else {
                mediaPlaceholder("无效媒体地址")
            }
        }
        .frame(width: 180, height: 125)
        .background(.secondary.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .contentShape(RoundedRectangle(cornerRadius: 12))
        .onTapGesture {
            if previewItem != nil {
                onPreview()
            }
        }
        .overlay(alignment: .topTrailing) {
            if canDelete {
                Button(role: .destructive, action: onDelete) {
                    Image(systemName: "trash")
                        .foregroundStyle(.white)
                        .padding(7)
                        .background(.black.opacity(0.6), in: Circle())
                }
                .padding(6)
                .accessibilityLabel("删除媒体")
            }
        }
    }

    private func mediaPlaceholder(_ text: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: "photo.badge.exclamationmark")
            Text(text).font(.caption)
        }
        .foregroundStyle(.secondary)
    }
}

private struct FullScreenMediaPreview: View {
    let session: MediaPreviewSession
    let onClose: () -> Void
    @State private var selectedID: String
    @State private var isImageZoomed = false

    init(session: MediaPreviewSession, onClose: @escaping () -> Void) {
        self.session = session
        self.onClose = onClose
        _selectedID = State(initialValue: session.selectedID)
    }

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black
                .ignoresSafeArea()
                .onTapGesture(perform: onClose)

            TabView(selection: $selectedID) {
                ForEach(session.items) { item in
                    ZStack {
                        Color.clear
                            .contentShape(Rectangle())
                            .onTapGesture(perform: onClose)

                        Group {
                            if item.isVideo {
                                RemoteVideoView(url: item.url)
                            } else {
                                ZoomableRemoteImage(url: item.url, isZoomed: $isImageZoomed)
                            }
                        }
                        .padding()
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .tag(item.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: session.items.count > 1 ? .automatic : .never))
            .simultaneousGesture(
                DragGesture(minimumDistance: 30)
                    .onEnded { value in
                        guard !isImageZoomed else { return }
                        if value.translation.height > 80 &&
                            abs(value.translation.width) < value.translation.height {
                            onClose()
                        }
                    }
            )
            .onChange(of: selectedID) {
                isImageZoomed = false
            }

            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(12)
                    .background(.black.opacity(0.55), in: Circle())
            }
            .padding()
            .accessibilityLabel("\u{5173}\u{95ed}\u{9884}\u{89c8}")
        }
    }
}

private struct ZoomableRemoteImage: View {
    let url: URL
    @Binding var isZoomed: Bool
    @State private var image: UIImage?
    @State private var loadFailed = false
    @State private var scale: CGFloat = 1
    @State private var lastScale: CGFloat = 1
    @State private var dragOffset: CGSize = .zero
    @State private var lastDragOffset: CGSize = .zero

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                if let image {
                    let size = fittedSize(for: image.size, in: proxy.size)
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(width: size.width, height: size.height)
                        .scaleEffect(scale)
                        .offset(dragOffset)
                        .gesture(magnificationGesture(imageSize: size, containerSize: proxy.size))
                        .highPriorityGesture(dragGesture(imageSize: size, containerSize: proxy.size))
                        .onTapGesture(count: 2) {
                            if scale > 1 {
                                resetZoom()
                            } else {
                                scale = 2.5
                                lastScale = 2.5
                                isZoomed = true
                            }
                        }
                } else if loadFailed {
                    Label("\u{9884}\u{89c8}\u{52a0}\u{8f7d}\u{5931}\u{8d25}", systemImage: "photo.badge.exclamationmark")
                        .foregroundStyle(.white)
                } else {
                    ProgressView()
                        .tint(.white)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .task(id: url) {
            await load()
        }
    }

    private func fittedSize(for imageSize: CGSize, in bounds: CGSize) -> CGSize {
        guard imageSize.width > 0, imageSize.height > 0, bounds.width > 0, bounds.height > 0 else {
            return bounds
        }
        let scale = min(bounds.width / imageSize.width, bounds.height / imageSize.height)
        return CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
    }

    private func magnificationGesture(imageSize: CGSize, containerSize: CGSize) -> some Gesture {
        MagnificationGesture()
            .onChanged { value in
                scale = min(max(lastScale * value, 1), 5)
                isZoomed = scale > 1.01
                dragOffset = clampedOffset(dragOffset, imageSize: imageSize, containerSize: containerSize)
            }
            .onEnded { value in
                lastScale = min(max(lastScale * value, 1), 5)
                scale = lastScale
                if scale <= 1.01 {
                    resetZoom()
                } else {
                    dragOffset = clampedOffset(dragOffset, imageSize: imageSize, containerSize: containerSize)
                    lastDragOffset = dragOffset
                    isZoomed = scale > 1.01
                }
            }
    }

    private func dragGesture(imageSize: CGSize, containerSize: CGSize) -> some Gesture {
        DragGesture(minimumDistance: scale > 1 ? 1 : 10_000)
            .onChanged { value in
                guard scale > 1 else { return }
                let proposedOffset = CGSize(
                    width: lastDragOffset.width + value.translation.width,
                    height: lastDragOffset.height + value.translation.height
                )
                dragOffset = clampedOffset(proposedOffset, imageSize: imageSize, containerSize: containerSize)
            }
            .onEnded { _ in
                guard scale > 1 else { return }
                dragOffset = clampedOffset(dragOffset, imageSize: imageSize, containerSize: containerSize)
                lastDragOffset = dragOffset
            }
    }

    private func clampedOffset(_ offset: CGSize, imageSize: CGSize, containerSize: CGSize) -> CGSize {
        let maxX = max((imageSize.width * scale - containerSize.width) / 2, 0)
        let maxY = max((imageSize.height * scale - containerSize.height) / 2, 0)
        return CGSize(
            width: min(max(offset.width, -maxX), maxX),
            height: min(max(offset.height, -maxY), maxY)
        )
    }

    private func resetZoom() {
        scale = 1
        lastScale = 1
        dragOffset = .zero
        lastDragOffset = .zero
        isZoomed = false
    }

    private func load() async {
        resetZoom()
        image = nil
        loadFailed = false
        do {
            let (data, _) = try await URLSession.shared.data(from: url)
            guard let loadedImage = UIImage(data: data) else {
                loadFailed = true
                return
            }
            image = loadedImage
        } catch {
            loadFailed = true
        }
    }
}

private struct RemoteVideoView: View {
    @State private var player: AVPlayer

    init(url: URL) {
        _player = State(initialValue: AVPlayer(url: url))
    }

    var body: some View {
        VideoPlayer(player: player)
            .onDisappear { player.pause() }
    }
}

private extension PointMedia {
    var isVideo: Bool {
        ["mp4", "webm", "mov", "avi", "mkv"]
            .contains((filename as NSString).pathExtension.lowercased())
    }
}
