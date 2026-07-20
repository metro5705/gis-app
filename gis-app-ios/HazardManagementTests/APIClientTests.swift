import Foundation
import XCTest
@testable import HazardManagement

final class APIClientTests: XCTestCase {
    override func tearDown() {
        URLProtocolStub.reset()
        super.tearDown()
    }

    private func makeClient(token: String? = nil) async throws -> APIClient {
        let configuration = try ServerConfiguration(scheme: .http, host: "192.168.1.20", port: 3000)
        let client = APIClient(session: makeTestSession())
        await client.configure(baseURL: configuration.baseURL, token: token)
        return client
    }

    private func response(
        for request: URLRequest,
        status: Int = 200,
        contentType: String = "application/json"
    ) -> HTTPURLResponse {
        HTTPURLResponse(
            url: request.url!,
            statusCode: status,
            httpVersion: nil,
            headerFields: ["Content-Type": contentType]
        )!
    }

    func testHealthUsesConfiguredBaseURLAndDecodesResponse() async throws {
        URLProtocolStub.handler = { request in
            XCTAssertEqual(request.url?.absoluteString, "http://192.168.1.20:3000/api/health")
            let data = #"{"status":"ok","service":"gis-point-app","version":"1.0.0","api_version":1,"server_time":"2026-06-30T12:00:00.000Z"}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let client = try await makeClient()
        let health = try await client.health()
        XCTAssertEqual(health, .fixture)
    }

    func testRequestBeforeConfigurationThrows() async {
        let client = APIClient(session: makeTestSession())
        await XCTAssertThrowsErrorAsync(try await client.health()) { error in
            XCTAssertEqual(error as? APIError, .notConfigured)
        }
    }

    func testLoginSendsJSONAndDeviceHeaderThenDecodesUser() async throws {
        URLProtocolStub.handler = { request in
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
            XCTAssertEqual(request.value(forHTTPHeaderField: "X-Client-Device-Id"), "device-123")
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            let object = try JSONSerialization.jsonObject(with: request.httpBody!) as? [String: String]
            XCTAssertEqual(object, ["username": "admin", "password": "secret"])
            let data = #"{"token":"jwt-token","user":{"id":"u1","username":"admin","role":"admin","regions":["默认区域"],"default_region":"默认区域","must_change_password":false}}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let client = try await makeClient()
        let result = try await client.login(username: "admin", password: "secret", deviceID: "device-123")
        XCTAssertEqual(result.token, "jwt-token")
        XCTAssertEqual(result.user.role, .admin)
    }

    func testLoginMapsUnauthorizedToCredentialError() async throws {
        URLProtocolStub.handler = { request in
            let data = #"{"error":"用户名或密码错误"}"#.data(using: .utf8)!
            return (self.response(for: request, status: 401), data)
        }
        let client = try await makeClient()

        await XCTAssertThrowsErrorAsync(
            try await client.login(username: "admin", password: "wrong", deviceID: "device")
        ) { error in
            XCTAssertEqual(error as? APIError, .validation("用户名或密码错误"))
        }
    }

    func testPointsUsesRepeatedFiltersAndViewMode() async throws {
        URLProtocolStub.handler = { request in
            let items = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!
            let values = Dictionary(grouping: items, by: \.name).mapValues { $0.compactMap(\.value).sorted() }
            XCTAssertEqual(values["view_mode"], ["construction"])
            XCTAssertEqual(values["color"], ["green", "yellow"])
            XCTAssertEqual(values["urgency"], ["important", "urgent"])
            return (self.response(for: request), Data("[]".utf8))
        }
        let client = try await makeClient()
        let points = try await client.points(
            mode: .construction,
            colors: ["yellow", "green"],
            urgencies: ["urgent", "important"]
        )
        XCTAssertTrue(points.isEmpty)
    }

    func testPointDetailDefaultsMissingOptionalAndMediaFields() async throws {
        URLProtocolStub.handler = { request in
            let data = #"{"id":"p1","name":"点位","color":"yellow","urgency":"minor","lng":116.3,"lat":39.9}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let client = try await makeClient()
        let point = try await client.point(id: "p1", mode: .construction)
        XCTAssertEqual(point.reporter, "")
        XCTAssertEqual(point.acceptanceWorkload, [:])
        XCTAssertEqual(point.beforeImages, [])
        XCTAssertEqual(point.afterImages, [])
        XCTAssertEqual(point.acceptanceImages, [])
    }

    func testPointDetailDecodesGroupedMedia() async throws {
        URLProtocolStub.handler = { request in
            let data = #"{"id":"p1","name":"点位","color":"green","urgency":"minor","lng":116.3,"lat":39.9,"before_images":[{"id":"m1","filename":"before.jpg","stage":"before"}],"after_images":[{"id":"m2","filename":"after.mp4","stage":"after"}],"acceptance_images":[{"id":"m3","filename":"accept.jpg","stage":"acceptance"}]}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let client = try await makeClient()
        let point = try await client.point(id: "p1", mode: .construction)
        XCTAssertEqual(point.beforeImages.map(\.id), ["m1"])
        XCTAssertEqual(point.afterImages.map(\.id), ["m2"])
        XCTAssertEqual(point.acceptanceImages.map(\.id), ["m3"])
    }

    func testAuthorizationHeaderFollowsConfiguredToken() async throws {
        var headers: [String?] = []
        URLProtocolStub.handler = { request in
            headers.append(request.value(forHTTPHeaderField: "Authorization"))
            let data = #"{"user":{"id":"u1","username":"admin","role":"admin","regions":[],"default_region":"默认区域","must_change_password":false}}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let anonymousClient = try await makeClient()
        let authenticatedClient = try await makeClient(token: "token-1")
        _ = try await anonymousClient.currentUser()
        _ = try await authenticatedClient.currentUser()
        XCTAssertEqual(headers.count, 2)
        XCTAssertNil(headers[0])
        XCTAssertEqual(headers[1], "Bearer token-1")
    }

    func testMapsHTTPFailuresWithoutExposingHTML() async throws {
        let client = try await makeClient()
        let cases: [(Int, String, APIError)] = [
            (401, #"{"error":"expired"}"#, .unauthorized),
            (403, #"{"error":"forbidden detail"}"#, .forbidden("forbidden detail")),
            (400, #"{"error":"bad field"}"#, .validation("bad field"))
        ]
        for (status, body, expected) in cases {
            URLProtocolStub.handler = { request in
                (self.response(for: request, status: status), Data(body.utf8))
            }
            await XCTAssertThrowsErrorAsync(try await client.currentUser()) { error in
                XCTAssertEqual(error as? APIError, expected)
            }
        }
        URLProtocolStub.handler = { request in
            (self.response(for: request, status: 500, contentType: "text/html"), Data("<html>secret</html>".utf8))
        }
        await XCTAssertThrowsErrorAsync(try await client.currentUser()) { error in
            XCTAssertEqual(error as? APIError, .server("服务器错误 (500)"))
        }
        URLProtocolStub.handler = { request in
            let data = #"{"error":"database path and internal detail"}"#.data(using: .utf8)!
            return (self.response(for: request, status: 500), data)
        }
        await XCTAssertThrowsErrorAsync(try await client.currentUser()) { error in
            XCTAssertEqual(error as? APIError, .server("服务器错误 (500)"))
        }
    }

    func testMultipartBodyContainsStageFileAndClosingBoundary() {
        var form = MultipartFormData(boundary: "BOUNDARY")
        form.addField(name: "stage", value: "before")
        form.addFile(name: "image", filename: "photo.jpg", mimeType: "image/jpeg", data: Data([1, 2, 3]))
        XCTAssertEqual(form.contentType, "multipart/form-data; boundary=BOUNDARY")
        let text = String(decoding: form.data, as: UTF8.self)
        XCTAssertTrue(text.contains("name=\"stage\""))
        XCTAssertTrue(text.contains("filename=\"photo.jpg\""))
        XCTAssertTrue(text.hasSuffix("--BOUNDARY--\r\n"))
    }

    func testParseWatermarkUsesImageMultipartEndpoint() async throws {
        URLProtocolStub.handler = { request in
            XCTAssertEqual(request.httpMethod, "POST")
            XCTAssertEqual(request.url?.path, "/api/points/parse-watermark-image")
            XCTAssertEqual(
                URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems,
                [URLQueryItem(name: "view_mode", value: "construction")]
            )
            XCTAssertTrue(request.value(forHTTPHeaderField: "Content-Type")?.hasPrefix("multipart/form-data; boundary=") == true)
            XCTAssertTrue(String(decoding: request.httpBody!, as: UTF8.self).contains("filename=\"watermark.jpg\""))
            let data = #"{"success":true,"lng":116.397,"lat":39.908,"name":"水印点位"}"#.data(using: .utf8)!
            return (self.response(for: request), data)
        }
        let payload = MediaPayload(
            id: UUID(),
            data: Data([1, 2, 3]),
            filename: "watermark.jpg",
            mimeType: "image/jpeg"
        )
        let client = try await makeClient(token: "token")
        let result = try await client.parseWatermark(payload, mode: .construction)
        XCTAssertEqual(result.name, "水印点位")
    }
}
