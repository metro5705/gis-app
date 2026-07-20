import Foundation
import XCTest
@testable import HazardManagement

@MainActor
final class RootFlowTests: XCTestCase {
    func testFreshInstallStartsOnLoginWithBundledServer() {
        let model = makeModel(configuration: nil)

        XCTAssertEqual(model.destination, .login)
        XCTAssertEqual(model.presentation, .login)
        XCTAssertEqual(model.configurationStore.configuration, ServerConfiguration.appDefault)
    }

    func testSuccessfulHealthAndBootstrapShowsMainTabs() async throws {
        let configuration = try ServerConfiguration(scheme: .http, host: "192.168.1.20", port: 3000)
        let model = makeModel(configuration: configuration)
        URLProtocolStub.handler = { request in
            switch request.url?.path {
            case "/api/health":
                return (self.response(for: request), try JSONEncoder().encode(HealthResponse.fixture))
            case "/api/mobile/bootstrap":
                return (self.response(for: request), try JSONEncoder().encode(BootstrapResponse.fixture))
            default:
                XCTFail("Unexpected request: \(request.url?.absoluteString ?? "nil")")
                return (self.response(for: request, status: 404), Data())
            }
        }

        await model.connect()

        XCTAssertEqual(model.destination, .main)
        XCTAssertNil(model.connectionError)
        XCTAssertEqual(model.bootstrap?.apiVersion, 1)
        XCTAssertTrue(model.isConnectionReady)
        XCTAssertEqual(model.presentation, .login)
    }

    func testPresentationMovesFromLoginToMainAndBackAfterLogout() async throws {
        let configuration = try ServerConfiguration(
            scheme: .http,
            host: "192.168.1.20",
            port: 3000
        )
        let model = makeModel(configuration: configuration)
        URLProtocolStub.handler = { request in
            switch request.url?.path {
            case "/api/health":
                return (self.response(for: request), try JSONEncoder().encode(HealthResponse.fixture))
            case "/api/mobile/bootstrap":
                return (self.response(for: request), try JSONEncoder().encode(BootstrapResponse.fixture))
            case "/api/auth/login":
                let login = LoginResponse(token: "token", user: .fixture())
                return (self.response(for: request), try JSONEncoder().encode(login))
            default:
                XCTFail("Unexpected request: \(request.url?.absoluteString ?? "nil")")
                return (self.response(for: request, status: 404), Data())
            }
        }

        await model.connect()
        XCTAssertEqual(model.presentation, .login)

        try await model.session.login(username: "admin", password: "secret")
        XCTAssertEqual(model.presentation, .main)

        await model.session.logout()
        XCTAssertEqual(model.presentation, .login)
    }

    func testStartRestoresAValidSavedLogin() async throws {
        let configuration = try ServerConfiguration(
            scheme: .http,
            host: "192.168.1.20",
            port: 3000
        )
        let suite = "RootFlowTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        let store = ServerConfigurationStore(defaults: defaults)
        try store.save(configuration)
        let tokens = InMemoryTokenStore(token: "saved-token")
        let model = RootFlowModel(
            configurationStore: store,
            apiClient: APIClient(session: makeTestSession()),
            tokens: tokens
        )
        URLProtocolStub.handler = { request in
            switch request.url?.path {
            case "/api/health":
                return (self.response(for: request), try JSONEncoder().encode(HealthResponse.fixture))
            case "/api/mobile/bootstrap":
                return (self.response(for: request), try JSONEncoder().encode(BootstrapResponse.fixture))
            case "/api/auth/me":
                return (self.response(for: request), try JSONEncoder().encode(CurrentUserResponse(user: .fixture())))
            default:
                XCTFail("Unexpected request: \(request.url?.absoluteString ?? "nil")")
                return (self.response(for: request, status: 404), Data())
            }
        }

        await model.start()

        XCTAssertEqual(model.presentation, .main)
        XCTAssertEqual(model.session.user?.username, "admin")
        XCTAssertEqual(tokens.token, "saved-token")
    }

    func testConnectionFailureStaysOnLoginWithReadableError() async throws {
        let configuration = try ServerConfiguration(scheme: .http, host: "192.168.1.20", port: 3000)
        let model = makeModel(configuration: configuration)
        URLProtocolStub.handler = { _ in throw URLError(.cannotConnectToHost) }

        await model.connect()

        XCTAssertEqual(model.destination, .login)
        XCTAssertFalse(model.isConnectionReady)
        XCTAssertNotNil(model.connectionError)
    }

    private func makeModel(configuration: ServerConfiguration?) -> RootFlowModel {
        let suite = "RootFlowTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        let store = ServerConfigurationStore(defaults: defaults)
        if let configuration {
            try! store.save(configuration)
        }
        return RootFlowModel(
            configurationStore: store,
            apiClient: APIClient(session: makeTestSession()),
            tokens: InMemoryTokenStore()
        )
    }

    private func response(for request: URLRequest, status: Int = 200) -> HTTPURLResponse {
        HTTPURLResponse(
            url: request.url!,
            statusCode: status,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )!
    }
}
