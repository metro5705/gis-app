import Foundation

enum ViewMode: String, Codable, CaseIterable, Sendable {
    case construction, acceptance
}

enum MediaStage: String, Codable, CaseIterable, Sendable {
    case before, after, acceptance
}

enum UserRole: String, Codable, CaseIterable, Sendable {
    case normal, advanced, admin
}

struct HealthResponse: Codable, Equatable, Sendable {
    let status: String
    let service: String
    let version: String
    let apiVersion: Int
    let serverTime: String

    private enum CodingKeys: String, CodingKey {
        case status, service, version
        case apiVersion = "api_version"
        case serverTime = "server_time"
    }
}

struct BootstrapCapabilities: Codable, Equatable, Sendable {
    let viewModes: [ViewMode]
    let anonymousBrowsing: Bool
    let mediaUpload: Bool
    let watermarkParse: Bool

    private enum CodingKeys: String, CodingKey {
        case viewModes = "view_modes"
        case anonymousBrowsing = "anonymous_browsing"
        case mediaUpload = "media_upload"
        case watermarkParse = "watermark_parse"
    }
}

struct BootstrapLimits: Codable, Equatable, Sendable {
    let imageMB: Int
    let videoMB: Int
    let mediaStageCounts: [String: Int]

    private enum CodingKeys: String, CodingKey {
        case imageMB = "image_mb"
        case videoMB = "video_mb"
        case mediaStageCounts = "media_stage_counts"
    }

    func limit(for stage: MediaStage) -> Int {
        mediaStageCounts[stage.rawValue] ?? 0
    }
}

struct BootstrapStatuses: Codable, Equatable, Sendable {
    let constructionOrder: [String]
    let constructionLabels: [String: String]
    let urgencyLabels: [String: String]
    let acceptanceOrder: [String]
    let acceptanceLabels: [String: String]

    private enum CodingKeys: String, CodingKey {
        case constructionOrder = "construction_order"
        case constructionLabels = "construction_labels"
        case urgencyLabels = "urgency_labels"
        case acceptanceOrder = "acceptance_order"
        case acceptanceLabels = "acceptance_labels"
    }
}

struct MarkerColor: Codable, Equatable, Sendable {
    let outer: String
    let inner: String
}

struct MarkerCondition: Codable, Equatable, Sendable {
    let field: String
    let value: String
}

struct MarkerRule: Codable, Equatable, Sendable {
    let markerKey: String
    let label: String
    let enabled: Bool
    let logic: String
    let conditions: [MarkerCondition]
}

struct MapDisplay: Codable, Equatable, Sendable {
    var zoomIndicatorVisible: Bool = true
    var labelHideZoomThreshold: Int = 11
    var viewportCullingThreshold: Int = 150
    var alwaysShowLabels: Bool = false

    private enum CodingKeys: String, CodingKey {
        case zoomIndicatorVisible = "zoom_indicator_visible"
        case labelHideZoomThreshold = "label_hide_zoom_threshold"
        case viewportCullingThreshold = "viewport_culling_threshold"
        case alwaysShowLabels = "always_show_labels"
    }
}

struct AmapWebSettings: Codable, Equatable, Sendable {
    let key: String
    let securityCode: String

    private enum CodingKeys: String, CodingKey {
        case key
        case securityCode = "security_code"
    }
}

struct BootstrapSettings: Codable, Equatable, Sendable {
    var amap: AmapWebSettings? = nil
    let markerColors: [String: MarkerColor]
    let markerRules: [MarkerRule]
    let mapDisplay: MapDisplay

    private enum CodingKeys: String, CodingKey {
        case amap
        case markerColors = "marker_colors"
        case markerRules = "marker_rules"
        case mapDisplay = "map_display"
    }
}

struct BootstrapResponse: Codable, Equatable, Sendable {
    let service: String
    let version: String
    let apiVersion: Int
    let serverTime: String
    let capabilities: BootstrapCapabilities
    let limits: BootstrapLimits
    let statuses: BootstrapStatuses
    let settings: BootstrapSettings

    private enum CodingKeys: String, CodingKey {
        case service, version, capabilities, limits, statuses, settings
        case apiVersion = "api_version"
        case serverTime = "server_time"
    }
}

struct UserDTO: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let username: String
    let role: UserRole
    let regions: [String]
    let defaultRegion: String
    let mustChangePassword: Bool
    let lastLoginAt: String?

    private enum CodingKeys: String, CodingKey {
        case id, username, role, regions
        case defaultRegion = "default_region"
        case mustChangePassword = "must_change_password"
        case lastLoginAt = "last_login_at"
    }

    init(
        id: String,
        username: String,
        role: UserRole,
        regions: [String],
        defaultRegion: String,
        mustChangePassword: Bool,
        lastLoginAt: String? = nil
    ) {
        self.id = id
        self.username = username
        self.role = role
        self.regions = regions
        self.defaultRegion = defaultRegion
        self.mustChangePassword = mustChangePassword
        self.lastLoginAt = lastLoginAt
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        username = try container.decode(String.self, forKey: .username)
        role = try container.decode(UserRole.self, forKey: .role)
        regions = try container.decodeIfPresent([String].self, forKey: .regions) ?? []
        defaultRegion = try container.decodeIfPresent(String.self, forKey: .defaultRegion) ?? ""
        mustChangePassword = try container.decodeIfPresent(Bool.self, forKey: .mustChangePassword) ?? false
        lastLoginAt = try container.decodeIfPresent(String.self, forKey: .lastLoginAt)
    }

    func settingMustChangePassword(_ value: Bool) -> UserDTO {
        UserDTO(
            id: id,
            username: username,
            role: role,
            regions: regions,
            defaultRegion: defaultRegion,
            mustChangePassword: value,
            lastLoginAt: lastLoginAt
        )
    }
}

struct LoginResponse: Codable, Equatable, Sendable {
    let token: String
    let user: UserDTO
}

struct CurrentUserResponse: Codable, Equatable, Sendable {
    let user: UserDTO
}

struct PointMedia: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let filename: String
    let stage: MediaStage

    init(id: String, filename: String, stage: MediaStage) {
        self.id = id
        self.filename = filename
        self.stage = stage
    }

    private enum CodingKeys: String, CodingKey { case id, filename, stage }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        filename = try container.decode(String.self, forKey: .filename)
        stage = try container.decodeIfPresent(MediaStage.self, forKey: .stage) ?? .before
    }
}

struct PointDTO: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let name: String
    let color: String
    let urgency: String
    let lng: Double
    let lat: Double
    let reporter: String
    let remark: String
    let acceptanceStatus: String
    let visibleInAcceptance: Bool
    let visibleInConstruction: Bool
    let region: String
    let acceptanceWorkload: [String: Double]
    let creatorID: String?
    let creatorName: String?
    let createdAt: String?
    let completedAt: String?
    let imageCount: Int
    let images: [PointMedia]
    let beforeImages: [PointMedia]
    let afterImages: [PointMedia]
    let acceptanceImages: [PointMedia]

    init(
        id: String,
        name: String,
        color: String,
        urgency: String,
        lng: Double,
        lat: Double,
        reporter: String,
        remark: String,
        acceptanceStatus: String,
        visibleInAcceptance: Bool,
        visibleInConstruction: Bool,
        region: String,
        acceptanceWorkload: [String: Double],
        creatorID: String?,
        creatorName: String?,
        createdAt: String?,
        completedAt: String?,
        imageCount: Int,
        images: [PointMedia],
        beforeImages: [PointMedia],
        afterImages: [PointMedia],
        acceptanceImages: [PointMedia]
    ) {
        self.id = id
        self.name = name
        self.color = color
        self.urgency = urgency
        self.lng = lng
        self.lat = lat
        self.reporter = reporter
        self.remark = remark
        self.acceptanceStatus = acceptanceStatus
        self.visibleInAcceptance = visibleInAcceptance
        self.visibleInConstruction = visibleInConstruction
        self.region = region
        self.acceptanceWorkload = acceptanceWorkload
        self.creatorID = creatorID
        self.creatorName = creatorName
        self.createdAt = createdAt
        self.completedAt = completedAt
        self.imageCount = imageCount
        self.images = images
        self.beforeImages = beforeImages
        self.afterImages = afterImages
        self.acceptanceImages = acceptanceImages
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, color, urgency, lng, lat, reporter, remark, region, images
        case acceptanceStatus = "acceptance_status"
        case visibleInAcceptance = "visible_in_acceptance"
        case visibleInConstruction = "visible_in_construction"
        case acceptanceWorkload = "acceptance_workload"
        case creatorID = "creator_id"
        case creatorName = "creator_name"
        case createdAt = "created_at"
        case completedAt = "completed_at"
        case imageCount = "image_count"
        case beforeImages = "before_images"
        case afterImages = "after_images"
        case acceptanceImages = "acceptance_images"
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        name = try container.decode(String.self, forKey: .name)
        color = try container.decodeIfPresent(String.self, forKey: .color) ?? "blue"
        urgency = try container.decodeIfPresent(String.self, forKey: .urgency) ?? "minor"
        lng = try container.decode(Double.self, forKey: .lng)
        lat = try container.decode(Double.self, forKey: .lat)
        reporter = try container.decodeIfPresent(String.self, forKey: .reporter) ?? ""
        remark = try container.decodeIfPresent(String.self, forKey: .remark) ?? ""
        acceptanceStatus = try container.decodeIfPresent(String.self, forKey: .acceptanceStatus) ?? "pending_acceptance"
        visibleInAcceptance = try container.decodeIfPresent(Bool.self, forKey: .visibleInAcceptance) ?? false
        visibleInConstruction = try container.decodeIfPresent(Bool.self, forKey: .visibleInConstruction) ?? true
        region = try container.decodeIfPresent(String.self, forKey: .region) ?? ""
        acceptanceWorkload = try container.decodeIfPresent([String: Double].self, forKey: .acceptanceWorkload) ?? [:]
        creatorID = try container.decodeIfPresent(String.self, forKey: .creatorID)
        creatorName = try container.decodeIfPresent(String.self, forKey: .creatorName)
        createdAt = try container.decodeIfPresent(String.self, forKey: .createdAt)
        completedAt = try container.decodeIfPresent(String.self, forKey: .completedAt)
        imageCount = try container.decodeIfPresent(Int.self, forKey: .imageCount) ?? 0
        let legacyImages = try container.decodeIfPresent([PointMedia].self, forKey: .images) ?? []
        images = legacyImages
        beforeImages = try container.decodeIfPresent([PointMedia].self, forKey: .beforeImages) ?? legacyImages
        afterImages = try container.decodeIfPresent([PointMedia].self, forKey: .afterImages) ?? []
        acceptanceImages = try container.decodeIfPresent([PointMedia].self, forKey: .acceptanceImages) ?? []
    }
}

struct PointInput: Encodable, Equatable, Sendable {
    var name: String
    var color: String
    var urgency: String
    var lng: Double
    var lat: Double
    var reporter: String
    var remark: String
    var acceptanceStatus: String?
    var visibleInAcceptance: Bool?
    var visibleInConstruction: Bool?
    var region: String?
    var acceptanceWorkload: [String: Double]

    private enum CodingKeys: String, CodingKey {
        case name, color, urgency, lng, lat, reporter, remark, region
        case acceptanceStatus = "acceptance_status"
        case visibleInAcceptance = "visible_in_acceptance"
        case visibleInConstruction = "visible_in_construction"
        case acceptanceWorkload = "acceptance_workload"
    }
}

struct WatermarkResult: Codable, Equatable, Sendable {
    let success: Bool
    let lng: Double
    let lat: Double
    let name: String
}

struct MediaPayload: Identifiable, Equatable, Sendable {
    let id: UUID
    let data: Data
    let filename: String
    let mimeType: String
}

struct PointMutationRequest: Encodable {
    let name: String
    let color: String
    let urgency: String
    let lng: Double
    let lat: Double
    let reporter: String
    let remark: String
    let acceptanceStatus: String?
    let visibleInAcceptance: Bool?
    let visibleInConstruction: Bool?
    let region: String?
    let acceptanceWorkload: [String: Double]
    let viewMode: ViewMode

    init(input: PointInput, viewMode: ViewMode) {
        name = input.name
        color = input.color
        urgency = input.urgency
        lng = input.lng
        lat = input.lat
        reporter = input.reporter
        remark = input.remark
        acceptanceStatus = input.acceptanceStatus
        visibleInAcceptance = input.visibleInAcceptance
        visibleInConstruction = input.visibleInConstruction
        region = input.region
        acceptanceWorkload = input.acceptanceWorkload
        self.viewMode = viewMode
    }

    private enum CodingKeys: String, CodingKey {
        case name, color, urgency, lng, lat, reporter, remark, region
        case acceptanceStatus = "acceptance_status"
        case visibleInAcceptance = "visible_in_acceptance"
        case visibleInConstruction = "visible_in_construction"
        case acceptanceWorkload = "acceptance_workload"
        case viewMode = "view_mode"
    }
}
