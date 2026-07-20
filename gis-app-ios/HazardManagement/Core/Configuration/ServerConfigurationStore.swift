import Combine
import Foundation

@MainActor
final class ServerConfigurationStore: ObservableObject {
    @Published private(set) var configuration: ServerConfiguration?

    private let defaults: UserDefaults
    private static let storageKey = "server_configuration"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults

        if let data = defaults.data(forKey: Self.storageKey),
           let decoded = try? JSONDecoder().decode(ServerConfiguration.self, from: data) {
            let migrated = ServerConfiguration.migrateBundledDefault(decoded)
            configuration = migrated
            if migrated != decoded, let migratedData = try? JSONEncoder().encode(migrated) {
                defaults.set(migratedData, forKey: Self.storageKey)
            }
        } else {
            configuration = .appDefault
        }
    }

    func save(_ configuration: ServerConfiguration) throws {
        do {
            let data = try JSONEncoder().encode(configuration)
            defaults.set(data, forKey: Self.storageKey)
            self.configuration = configuration
        } catch {
            throw ServerConfigurationError.persistenceFailed
        }
    }

    func clear() {
        defaults.removeObject(forKey: Self.storageKey)
        configuration = .appDefault
    }
}
