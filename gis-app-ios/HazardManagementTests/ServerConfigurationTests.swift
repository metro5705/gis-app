import Foundation
import XCTest
@testable import HazardManagement

final class ServerConfigurationTests: XCTestCase {
    func testTrimsHostAndBuildsBaseURL() throws {
        let configuration = try ServerConfiguration(
            scheme: .http,
            host: " 192.168.1.20 ",
            port: 3000
        )

        XCTAssertEqual(configuration.host, "192.168.1.20")
        XCTAssertEqual(configuration.baseURL.absoluteString, "http://192.168.1.20:3000")
    }

    func testAcceptsSupportedHostSyntax() throws {
        for host in ["192.168.1.20", "fe80::1", "example.com", "device.local", "localhost"] {
            let configuration = try ServerConfiguration(
                scheme: .http,
                host: host,
                port: 3000
            )

            XCTAssertEqual(configuration.host, host)
        }

        let configuration = try ServerConfiguration(scheme: .http, host: "fe80::1", port: 3000)

        XCTAssertEqual(configuration.baseURL.host, "fe80::1")
    }

    func testRejectsInvalidAddresses() {
        assertInvalid(host: "host/path", port: 443)
        assertInvalid(host: "", port: 443)
        assertInvalid(host: "host", port: 0)
        assertInvalid(host: "host", port: 65_536)
        assertInvalid(host: "http://host", port: 443)
        assertInvalid(host: "host?query", port: 443)
        assertInvalid(host: "host#fragment", port: 443)
        assertInvalid(host: "host name", port: 443)
        assertInvalid(host: "%", port: 443)
        assertInvalid(host: "@", port: 443)
        assertInvalid(host: "[fe80::1]", port: 443)
        assertInvalid(host: "bad_host", port: 443)
        assertInvalid(host: "bad..host", port: 443)
        assertInvalid(host: "-bad.com", port: 443)
        assertInvalid(host: "bad-.com", port: 443)
    }

    func testNormalizesPastedServerHostForTheSettingsForm() {
        XCTAssertEqual(ServerAddressInput.normalizedHost(" http://192.168.1.20/ "), "192.168.1.20")
        XCTAssertEqual(ServerAddressInput.normalizedHost("https://example.com:8443/"), "example.com")
        XCTAssertEqual(ServerAddressInput.normalizedHost("device.local/"), "device.local")
    }

    func testBundledDefaultServerMatchesDeployment() {
        XCTAssertEqual(ServerConfiguration.appDefault.baseURL.absoluteString, "https://dt.636096.xyz:443")
    }

    @MainActor
    func testMigratesThePreviousBundledDefaultToHTTPS() throws {
        let suiteName = "ServerConfigurationTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defaults.removePersistentDomain(forName: suiteName)
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let previousDefault = try ServerConfiguration(
            scheme: .http,
            host: "dt.636096.xyz",
            port: 3000
        )
        defaults.set(try JSONEncoder().encode(previousDefault), forKey: "server_configuration")

        let store = ServerConfigurationStore(defaults: defaults)

        XCTAssertEqual(store.configuration, ServerConfiguration.appDefault)
        let persistedData = try XCTUnwrap(defaults.data(forKey: "server_configuration"))
        XCTAssertEqual(
            try JSONDecoder().decode(ServerConfiguration.self, from: persistedData),
            ServerConfiguration.appDefault
        )
    }

    @MainActor
    func testPersistsReloadsAndClearsConfiguration() throws {
        let suiteName = "ServerConfigurationTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defaults.removePersistentDomain(forName: suiteName)
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let configuration = try ServerConfiguration(
            scheme: .https,
            host: "hazards.local",
            port: 8443
        )
        let store = ServerConfigurationStore(defaults: defaults)

        try store.save(configuration)

        let reloadedStore = ServerConfigurationStore(defaults: defaults)
        XCTAssertEqual(reloadedStore.configuration, configuration)

        reloadedStore.clear()
        XCTAssertEqual(reloadedStore.configuration, ServerConfiguration.appDefault)
        XCTAssertEqual(ServerConfigurationStore(defaults: defaults).configuration, ServerConfiguration.appDefault)
    }

    @MainActor
    func testCorruptPersistenceLoadsAsNilAndCanBeCleared() throws {
        let suiteName = "ServerConfigurationTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defaults.removePersistentDomain(forName: suiteName)
        defer { defaults.removePersistentDomain(forName: suiteName) }
        defaults.set(Data("not-json".utf8), forKey: "server_configuration")

        let store = ServerConfigurationStore(defaults: defaults)

        XCTAssertEqual(store.configuration, ServerConfiguration.appDefault)
        store.clear()
        XCTAssertNil(defaults.object(forKey: "server_configuration"))
        XCTAssertEqual(store.configuration, ServerConfiguration.appDefault)
    }

    @MainActor
    func testSemanticallyInvalidPersistenceLoadsAsNilAndCanBeCleared() throws {
        let suiteName = "ServerConfigurationTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defaults.removePersistentDomain(forName: suiteName)
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let data = try XCTUnwrap(
            #"{"scheme":"https","host":"bad_host","port":443}"#.data(using: .utf8)
        )

        XCTAssertThrowsError(try JSONDecoder().decode(ServerConfiguration.self, from: data)) { error in
            guard case DecodingError.dataCorrupted(let context) = error else {
                return XCTFail("Expected dataCorrupted, got \(error)")
            }
            XCTAssertTrue(context.debugDescription.contains("invalid host or port"))
        }

        defaults.set(data, forKey: "server_configuration")
        let store = ServerConfigurationStore(defaults: defaults)

        XCTAssertEqual(store.configuration, ServerConfiguration.appDefault)
        store.clear()
        XCTAssertNil(defaults.object(forKey: "server_configuration"))
        XCTAssertEqual(store.configuration, ServerConfiguration.appDefault)
    }

    private func assertInvalid(
        host: String,
        port: Int,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        XCTAssertThrowsError(
            try ServerConfiguration(scheme: .https, host: host, port: port),
            file: file,
            line: line
        ) { error in
            XCTAssertEqual(
                error as? ServerConfigurationError,
                .invalidAddress,
                file: file,
                line: line
            )
        }
    }
}
