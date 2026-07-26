import Combine
import Foundation

@MainActor
final class PointsStore: ObservableObject {
    typealias AuthorizationFailureHandler = @MainActor () async -> Void
    typealias BootstrapLoader = () async throws -> BootstrapResponse

    @Published var mode: ViewMode = .construction {
        didSet {
            guard mode != oldValue else { return }
            selectedColors.removeAll()
            selectedUrgencies.removeAll()
        }
    }
    @Published var selectedColors: Set<String> = []
    @Published var selectedUrgencies: Set<String> = []
    @Published var searchText = ""
    @Published private(set) var points: [PointDTO] = []
    @Published var selectedPointID: String?
    @Published private(set) var errorMessage: String?
    @Published private(set) var isLoading = false
    @Published private(set) var bootstrap: BootstrapResponse?

    private let api: any APIProviding
    private let onAuthorizationFailure: AuthorizationFailureHandler
    private let bootstrapLoader: () async throws -> BootstrapResponse
    private var refreshGeneration = 0

    init(
        api: any APIProviding,
        onAuthorizationFailure: @escaping AuthorizationFailureHandler = {},
        bootstrapLoader: @escaping BootstrapLoader = { throw APIError.notConfigured }
    ) {
        self.api = api
        self.onAuthorizationFailure = onAuthorizationFailure
        self.bootstrapLoader = bootstrapLoader
    }

    var visiblePoints: [PointDTO] {
        let term = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !term.isEmpty else { return points }
        return points.filter { point in
            point.searchableText(mode: mode, statuses: statuses)
                .localizedCaseInsensitiveContains(term)
        }
    }

    var statusKeys: [String] {
        mode == .construction ? statuses.constructionOrder : statuses.acceptanceOrder
    }

    var urgencyKeys: [String] {
        ["urgent", "important", "minor"]
    }

    var markerColors: [String: MarkerColor] {
        bootstrap?.settings.markerColors ?? [:]
    }

    func configure(with bootstrap: BootstrapResponse) {
        self.bootstrap = bootstrap
    }

    func statusLabel(for key: String) -> String {
        if mode == .construction {
            return statuses.constructionLabels[key] ?? key
        }
        return statuses.acceptanceLabels[key] ?? key
    }

    func urgencyLabel(for key: String) -> String {
        statuses.urgencyLabels[key] ?? key
    }

    func refresh() async {
        refreshGeneration += 1
        let generation = refreshGeneration
        isLoading = true
        defer {
            if generation == refreshGeneration {
                isLoading = false
            }
        }
        do {
            await refreshBootstrapIfAvailable()
            let loaded = try await api.points(
                mode: mode,
                colors: selectedColors,
                urgencies: selectedUrgencies
            )
            guard generation == refreshGeneration else { return }
            points = loaded
            errorMessage = nil
            if let selectedPointID, !loaded.contains(where: { $0.id == selectedPointID }) {
                self.selectedPointID = nil
            }
        } catch APIError.unauthorized {
            guard generation == refreshGeneration else { return }
            errorMessage = APIError.unauthorized.localizedDescription
            await onAuthorizationFailure()
        } catch {
            guard generation == refreshGeneration else { return }
            errorMessage = error.localizedDescription
        }
    }

    func loadDetail(id: String) async throws -> PointDTO {
        do {
            return try await api.point(id: id, mode: mode)
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        }
    }

    func create(_ input: PointInput) async throws -> PointDTO {
        do {
            let created = try await api.createPoint(input, mode: mode)
            await refresh()
            return created
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func update(id: String, input: PointInput) async throws -> PointDTO {
        do {
            let updated = try await api.updatePoint(id: id, input: input, mode: mode)
            await refresh()
            return updated
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func delete(id: String) async throws {
        do {
            try await api.deletePoint(id: id, mode: mode)
            selectedPointID = nil
            await refresh()
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func uploadMedia(
        pointID: String,
        stage: MediaStage,
        payload: MediaPayload
    ) async throws -> PointMedia {
        do {
            return try await api.uploadMedia(
                pointID: pointID,
                stage: stage,
                payload: payload,
                mode: mode
            )
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func deleteMedia(pointID: String, mediaID: String) async throws {
        do {
            try await api.deleteMedia(pointID: pointID, mediaID: mediaID, mode: mode)
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func parseWatermark(_ payload: MediaPayload) async throws -> WatermarkResult {
        do {
            return try await api.parseWatermark(payload, mode: mode)
        } catch APIError.unauthorized {
            await onAuthorizationFailure()
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func clear() {
        points = []
        selectedPointID = nil
        errorMessage = nil
    }

    private var statuses: BootstrapStatuses {
        bootstrap?.statuses ?? .fallback
    }

    private func refreshBootstrapIfAvailable() async {
        do {
            configure(with: try await bootstrapLoader())
        } catch {
            return
        }
    }
}

extension BootstrapStatuses {
    static let fallback = BootstrapStatuses(
        constructionOrder: ["green", "yellow", "blue", "temporary", "red"],
        constructionLabels: [
            "green": "已完工",
            "yellow": "待割接",
            "blue": "待施工",
            "temporary": "临时处理",
            "red": "无法完工"
        ],
        urgencyLabels: [
            "urgent": "建设派单",
            "important": "维护派单",
            "minor": "待派单"
        ],
        acceptanceOrder: ["pending_acceptance", "rectification_required", "accepted"],
        acceptanceLabels: [
            "pending_acceptance": "待验收",
            "rectification_required": "验收需整改",
            "accepted": "验收通过"
        ]
    )
}

extension PointDTO {
    func statusLabel(mode: ViewMode, statuses: BootstrapStatuses) -> String {
        if mode == .acceptance {
            return statuses.acceptanceLabels[acceptanceStatus] ?? acceptanceStatus
        }
        return statuses.constructionLabels[color] ?? color
    }

    func searchableText(mode: ViewMode, statuses: BootstrapStatuses) -> String {
        [
            name,
            reporter,
            remark,
            statusLabel(mode: mode, statuses: statuses),
            statuses.urgencyLabels[urgency] ?? urgency
        ].joined(separator: " ")
    }
}
