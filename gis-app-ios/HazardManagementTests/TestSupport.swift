import Foundation
import XCTest
@testable import HazardManagement

final class URLProtocolStub: URLProtocol {
    typealias Handler = (URLRequest) throws -> (HTTPURLResponse, Data)

    static var handler: Handler?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.handler else {
            client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
            return
        }
        do {
            let (response, data) = try handler(request)
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
    static func reset() { handler = nil }
}

func makeTestSession() -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [URLProtocolStub.self]
    return URLSession(configuration: configuration)
}

func XCTAssertThrowsErrorAsync<T>(
    _ expression: @autoclosure () async throws -> T,
    file: StaticString = #filePath,
    line: UInt = #line,
    _ verify: (Error) -> Void = { _ in }
) async {
    do {
        _ = try await expression()
        XCTFail("Expected expression to throw", file: file, line: line)
    } catch {
        verify(error)
    }
}

extension HealthResponse {
    static let fixture = HealthResponse(
        status: "ok",
        service: "gis-point-app",
        version: "1.0.0",
        apiVersion: 1,
        serverTime: "2026-06-30T12:00:00.000Z"
    )
}

extension BootstrapResponse {
    static let fixture = BootstrapResponse(
        service: "gis-point-app",
        version: "1.0.0",
        apiVersion: 1,
        serverTime: "2026-06-30T12:00:00.000Z",
        capabilities: BootstrapCapabilities(
            viewModes: [.construction, .acceptance],
            anonymousBrowsing: false,
            mediaUpload: true,
            watermarkParse: true
        ),
        limits: BootstrapLimits(
            imageMB: 20,
            videoMB: 50,
            mediaStageCounts: ["before": 3, "after": 3, "acceptance": 9]
        ),
        statuses: BootstrapStatuses(
            constructionOrder: ["green", "yellow", "blue", "temporary", "red"],
            constructionLabels: [
                "green": "已完工", "yellow": "待割接", "blue": "待施工",
                "temporary": "临时处理", "red": "无法完工"
            ],
            urgencyLabels: [
                "urgent": "建设派单", "important": "维护派单", "minor": "待派单"
            ],
            acceptanceOrder: ["pending_acceptance", "rectification_required", "accepted"],
            acceptanceLabels: [
                "pending_acceptance": "待验收",
                "rectification_required": "验收需整改",
                "accepted": "验收通过"
            ]
        ),
        settings: BootstrapSettings(markerColors: [:], markerRules: [], mapDisplay: .init())
    )
}

extension PointDTO {
    static func fixture(
        id: String = "point-1",
        name: String = "测试点位",
        reporter: String = "张工",
        remark: String = "",
        color: String = "yellow",
        urgency: String = "minor",
        acceptanceStatus: String = "pending_acceptance",
        lng: Double = 116.397,
        lat: Double = 39.908
    ) -> PointDTO {
        PointDTO(
            id: id,
            name: name,
            color: color,
            urgency: urgency,
            lng: lng,
            lat: lat,
            reporter: reporter,
            remark: remark,
            acceptanceStatus: acceptanceStatus,
            visibleInAcceptance: false,
            visibleInConstruction: true,
            region: "默认区域",
            acceptanceWorkload: [:],
            creatorID: "user-1",
            creatorName: "admin",
            createdAt: nil,
            completedAt: nil,
            imageCount: 0,
            images: [],
            beforeImages: [],
            afterImages: [],
            acceptanceImages: []
        )
    }
}

final class APIClientStub: APIProviding, @unchecked Sendable {
    var authorizationTokens: [String?] = []
    var pointsRequests: [(mode: ViewMode, colors: Set<String>, urgencies: Set<String>)] = []
    var pointRequests: [(id: String, mode: ViewMode)] = []
    var createPointRequests: [(input: PointInput, mode: ViewMode)] = []
    var updatePointRequests: [(id: String, input: PointInput, mode: ViewMode)] = []
    var deletePointRequests: [(id: String, mode: ViewMode)] = []
    var uploadedPayloadIDs: [UUID] = []
    var uploadMediaHandler: ((String, MediaStage, MediaPayload, ViewMode) -> Result<PointMedia, Error>)?
    var healthResult: Result<HealthResponse, Error> = .success(.fixture)
    var bootstrapResult: Result<BootstrapResponse, Error> = .success(.fixture)
    var loginResult: Result<LoginResponse, Error> = .failure(APIError.server("未配置登录测试"))
    var currentUserResult: Result<CurrentUserResponse, Error> = .failure(APIError.unauthorized)
    var changePasswordResult: Result<Void, Error> = .success(())
    var pointsResult: Result<[PointDTO], Error> = .success([])
    var pointResult: Result<PointDTO, Error> = .success(.fixture())
    var createPointResult: Result<PointDTO, Error> = .success(.fixture())
    var updatePointResult: Result<PointDTO, Error> = .success(.fixture())
    var deletePointResult: Result<Void, Error> = .success(())
    var uploadMediaResult: Result<PointMedia, Error> = .success(
        PointMedia(id: "media-1", filename: "photo.jpg", stage: .before)
    )
    var deleteMediaResult: Result<Void, Error> = .success(())
    var watermarkResult: Result<WatermarkResult, Error> = .success(
        WatermarkResult(success: true, lng: 116.397, lat: 39.908, name: "测试点位")
    )

    func setAuthorizationToken(_ token: String?) async { authorizationTokens.append(token) }

    func health() async throws -> HealthResponse { try healthResult.get() }
    func bootstrap() async throws -> BootstrapResponse { try bootstrapResult.get() }
    func login(username: String, password: String, deviceID: String) async throws -> LoginResponse {
        try loginResult.get()
    }
    func currentUser() async throws -> CurrentUserResponse { try currentUserResult.get() }
    func changePassword(old: String, new: String) async throws { _ = try changePasswordResult.get() }
    func points(mode: ViewMode, colors: Set<String>, urgencies: Set<String>) async throws -> [PointDTO] {
        pointsRequests.append((mode, colors, urgencies))
        return try pointsResult.get()
    }
    func point(id: String, mode: ViewMode) async throws -> PointDTO {
        pointRequests.append((id, mode))
        return try pointResult.get()
    }
    func createPoint(_ input: PointInput, mode: ViewMode) async throws -> PointDTO {
        createPointRequests.append((input, mode))
        return try createPointResult.get()
    }
    func updatePoint(id: String, input: PointInput, mode: ViewMode) async throws -> PointDTO {
        updatePointRequests.append((id, input, mode))
        return try updatePointResult.get()
    }
    func deletePoint(id: String, mode: ViewMode) async throws {
        deletePointRequests.append((id, mode))
        _ = try deletePointResult.get()
    }
    func uploadMedia(
        pointID: String,
        stage: MediaStage,
        payload: MediaPayload,
        mode: ViewMode
    ) async throws -> PointMedia {
        uploadedPayloadIDs.append(payload.id)
        if let uploadMediaHandler {
            return try uploadMediaHandler(pointID, stage, payload, mode).get()
        }
        return try uploadMediaResult.get()
    }
    func deleteMedia(pointID: String, mediaID: String, mode: ViewMode) async throws {
        _ = try deleteMediaResult.get()
    }
    func parseWatermark(_ payload: MediaPayload, mode: ViewMode) async throws -> WatermarkResult {
        try watermarkResult.get()
    }
}

final class InMemoryTokenStore: TokenStoring {
    var token: String?

    init(token: String? = nil) {
        self.token = token
    }
}

extension UserDTO {
    static func fixture(
        role: UserRole = .admin,
        mustChangePassword: Bool = false
    ) -> UserDTO {
        UserDTO(
            id: "user-1",
            username: "admin",
            role: role,
            regions: ["默认区域"],
            defaultRegion: "默认区域",
            mustChangePassword: mustChangePassword
        )
    }
}
