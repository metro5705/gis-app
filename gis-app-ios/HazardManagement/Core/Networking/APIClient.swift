import Foundation

protocol APIProviding: Sendable {
    func setAuthorizationToken(_ token: String?) async
    func health() async throws -> HealthResponse
    func bootstrap() async throws -> BootstrapResponse
    func login(username: String, password: String, deviceID: String) async throws -> LoginResponse
    func currentUser() async throws -> CurrentUserResponse
    func changePassword(old: String, new: String) async throws
    func points(mode: ViewMode, colors: Set<String>, urgencies: Set<String>) async throws -> [PointDTO]
    func point(id: String, mode: ViewMode) async throws -> PointDTO
    func createPoint(_ input: PointInput, mode: ViewMode) async throws -> PointDTO
    func updatePoint(id: String, input: PointInput, mode: ViewMode) async throws -> PointDTO
    func deletePoint(id: String, mode: ViewMode) async throws
    func uploadMedia(pointID: String, stage: MediaStage, payload: MediaPayload, mode: ViewMode) async throws -> PointMedia
    func deleteMedia(pointID: String, mediaID: String, mode: ViewMode) async throws
    func parseWatermark(_ payload: MediaPayload, mode: ViewMode) async throws -> WatermarkResult
}

actor APIClient: APIProviding {
    private var baseURL: URL?
    private var token: String?
    private let session: URLSession
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(session: URLSession = .shared) {
        self.session = session
    }

    func configure(baseURL: URL?, token: String?) {
        self.baseURL = baseURL
        self.token = token
    }

    func setAuthorizationToken(_ token: String?) {
        self.token = token
    }

    func health() async throws -> HealthResponse {
        try await request(path: "/api/health")
    }

    func bootstrap() async throws -> BootstrapResponse {
        try await request(path: "/api/mobile/bootstrap")
    }

    func login(username: String, password: String, deviceID: String) async throws -> LoginResponse {
        let body = try encoder.encode(LoginRequest(username: username, password: password))
        do {
            return try await request(
                path: "/api/auth/login",
                method: "POST",
                body: body,
                contentType: "application/json",
                headers: ["X-Client-Device-Id": deviceID]
            )
        } catch APIError.unauthorized {
            throw APIError.validation("用户名或密码错误")
        }
    }

    func currentUser() async throws -> CurrentUserResponse {
        try await request(path: "/api/auth/me")
    }

    func changePassword(old: String, new: String) async throws {
        let body = try encoder.encode(ChangePasswordRequest(oldPassword: old, newPassword: new))
        try await requestVoid(
            path: "/api/auth/password",
            method: "PUT",
            body: body,
            contentType: "application/json"
        )
    }

    func points(mode: ViewMode, colors: Set<String>, urgencies: Set<String>) async throws -> [PointDTO] {
        var query = [URLQueryItem(name: "view_mode", value: mode.rawValue)]
        query.append(contentsOf: colors.sorted().map { URLQueryItem(name: "color", value: $0) })
        query.append(contentsOf: urgencies.sorted().map { URLQueryItem(name: "urgency", value: $0) })
        return try await request(path: "/api/points", queryItems: query)
    }

    func point(id: String, mode: ViewMode) async throws -> PointDTO {
        try await request(
            path: "/api/points/\(id)",
            queryItems: [URLQueryItem(name: "view_mode", value: mode.rawValue)]
        )
    }

    func createPoint(_ input: PointInput, mode: ViewMode) async throws -> PointDTO {
        let body = try encoder.encode(PointMutationRequest(input: input, viewMode: mode))
        return try await request(
            path: "/api/points",
            method: "POST",
            body: body,
            contentType: "application/json"
        )
    }

    func updatePoint(id: String, input: PointInput, mode: ViewMode) async throws -> PointDTO {
        let body = try encoder.encode(PointMutationRequest(input: input, viewMode: mode))
        return try await request(
            path: "/api/points/\(id)",
            method: "PUT",
            body: body,
            contentType: "application/json"
        )
    }

    func deletePoint(id: String, mode: ViewMode) async throws {
        try await requestVoid(
            path: "/api/points/\(id)",
            method: "DELETE",
            queryItems: [URLQueryItem(name: "view_mode", value: mode.rawValue)]
        )
    }

    func uploadMedia(
        pointID: String,
        stage: MediaStage,
        payload: MediaPayload,
        mode: ViewMode
    ) async throws -> PointMedia {
        var form = MultipartFormData()
        form.addField(name: "stage", value: stage.rawValue)
        form.addFile(
            name: "image",
            filename: payload.filename,
            mimeType: payload.mimeType,
            data: payload.data
        )
        return try await request(
            path: "/api/points/\(pointID)/images",
            method: "POST",
            queryItems: [URLQueryItem(name: "view_mode", value: mode.rawValue)],
            body: form.data,
            contentType: form.contentType
        )
    }

    func deleteMedia(pointID: String, mediaID: String, mode: ViewMode) async throws {
        try await requestVoid(
            path: "/api/points/\(pointID)/images/\(mediaID)",
            method: "DELETE",
            queryItems: [URLQueryItem(name: "view_mode", value: mode.rawValue)]
        )
    }

    func parseWatermark(_ payload: MediaPayload, mode: ViewMode) async throws -> WatermarkResult {
        var form = MultipartFormData()
        form.addFile(
            name: "image",
            filename: payload.filename,
            mimeType: payload.mimeType,
            data: payload.data
        )
        return try await request(
            path: "/api/points/parse-watermark-image",
            method: "POST",
            queryItems: [URLQueryItem(name: "view_mode", value: mode.rawValue)],
            body: form.data,
            contentType: form.contentType
        )
    }

    private func request<Response: Decodable>(
        path: String,
        method: String = "GET",
        queryItems: [URLQueryItem] = [],
        body: Data? = nil,
        contentType: String? = nil,
        headers: [String: String] = [:]
    ) async throws -> Response {
        let (data, response) = try await perform(
            path: path,
            method: method,
            queryItems: queryItems,
            body: body,
            contentType: contentType,
            headers: headers
        )
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding("服务器响应格式错误")
        }
    }

    private func requestVoid(
        path: String,
        method: String,
        queryItems: [URLQueryItem] = [],
        body: Data? = nil,
        contentType: String? = nil
    ) async throws {
        _ = try await perform(
            path: path,
            method: method,
            queryItems: queryItems,
            body: body,
            contentType: contentType,
            headers: [:]
        )
    }

    private func perform(
        path: String,
        method: String,
        queryItems: [URLQueryItem],
        body: Data?,
        contentType: String?,
        headers: [String: String]
    ) async throws -> (Data, HTTPURLResponse) {
        guard let baseURL else { throw APIError.notConfigured }
        guard var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            throw APIError.notConfigured
        }
        components.path = path
        components.queryItems = queryItems.isEmpty ? nil : queryItems
        guard let url = components.url else { throw APIError.notConfigured }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        if let contentType { request.setValue(contentType, forHTTPHeaderField: "Content-Type") }
        if let token, !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }

        let data: Data
        let rawResponse: URLResponse
        do {
            (data, rawResponse) = try await session.data(for: request)
        } catch {
            throw APIError.transport(error.localizedDescription)
        }
        guard let response = rawResponse as? HTTPURLResponse else { throw APIError.invalidResponse }
        guard (200...299).contains(response.statusCode) else {
            throw httpError(status: response.statusCode, data: data, response: response)
        }
        return (data, response)
    }

    private func httpError(status: Int, data: Data, response: HTTPURLResponse) -> APIError {
        let isJSON = response.value(forHTTPHeaderField: "Content-Type")?
            .lowercased().contains("application/json") == true
        let message = isJSON ? (try? decoder.decode(ErrorEnvelope.self, from: data).error) : nil
        switch status {
        case 401: return .unauthorized
        case 403: return .forbidden(message ?? "权限不足")
        case 400, 422: return .validation(message ?? "提交内容有误")
        case 500...599: return .server("服务器错误 (\(status))")
        default: return .server(message ?? "服务器错误 (\(status))")
        }
    }
}

private struct LoginRequest: Encodable {
    let username: String
    let password: String
}

private struct ChangePasswordRequest: Encodable {
    let oldPassword: String
    let newPassword: String

    private enum CodingKeys: String, CodingKey {
        case oldPassword = "old_password"
        case newPassword = "new_password"
    }
}

private struct ErrorEnvelope: Decodable {
    let error: String
}
