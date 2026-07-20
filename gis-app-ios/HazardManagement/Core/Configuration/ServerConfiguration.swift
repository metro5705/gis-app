import Foundation
import Network

enum ServerScheme: String, Codable, CaseIterable, Sendable {
    case http, https
}

enum ServerConfigurationError: Error, Equatable {
    case invalidAddress, persistenceFailed
}

enum ServerAddressInput {
    static func normalizedHost(_ input: String) -> String {
        let value = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.contains("://"),
           let components = URLComponents(string: value),
           let host = components.host,
           !host.isEmpty {
            return host
        }
        return value.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }
}

struct ServerConfiguration: Codable, Equatable, Sendable {
    static let appDefault = try! ServerConfiguration(
        scheme: .https,
        host: "dt.636096.xyz",
        port: 443
    )

    static let previousAppDefault = try! ServerConfiguration(
        scheme: .http,
        host: "dt.636096.xyz",
        port: 3000
    )

    static func migrateBundledDefault(_ configuration: ServerConfiguration) -> ServerConfiguration {
        configuration == previousAppDefault ? appDefault : configuration
    }

    let scheme: ServerScheme
    let host: String
    let port: Int

    private enum CodingKeys: String, CodingKey {
        case scheme, host, port
    }

    init(scheme: ServerScheme, host: String, port: Int) throws {
        let normalizedHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
        let isIPAddress = IPv4Address(normalizedHost) != nil || IPv6Address(normalizedHost) != nil

        guard !normalizedHost.isEmpty,
              isIPAddress || Self.isValidDNSHost(normalizedHost),
              (1...65_535).contains(port) else {
            throw ServerConfigurationError.invalidAddress
        }

        var components = URLComponents()
        components.scheme = scheme.rawValue
        components.host = normalizedHost
        components.port = port

        guard let url = components.url,
              let urlHost = url.host,
              urlHost.caseInsensitiveCompare(normalizedHost) == .orderedSame else {
            throw ServerConfigurationError.invalidAddress
        }

        self.scheme = scheme
        self.host = normalizedHost
        self.port = port
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let scheme = try container.decode(ServerScheme.self, forKey: .scheme)
        let host = try container.decode(String.self, forKey: .host)
        let port = try container.decode(Int.self, forKey: .port)

        do {
            try self.init(scheme: scheme, host: host, port: port)
        } catch ServerConfigurationError.invalidAddress {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "Server configuration contains an invalid host or port."
                )
            )
        }
    }

    var baseURL: URL {
        var components = URLComponents()
        components.scheme = scheme.rawValue
        components.host = host
        components.port = port
        return components.url!
    }

    private static func isValidDNSHost(_ host: String) -> Bool {
        guard host.utf8.count <= 253 else { return false }

        let allowedCharacters = CharacterSet(
            charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-"
        )
        return host.split(separator: ".", omittingEmptySubsequences: false).allSatisfy { label in
            (1...63).contains(label.utf8.count) &&
                label.first != "-" &&
                label.last != "-" &&
                label.unicodeScalars.allSatisfy { allowedCharacters.contains($0) }
        }
    }
}
