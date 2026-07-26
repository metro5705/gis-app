import Foundation
import Security

protocol TokenStoring: AnyObject {
    var token: String? { get set }
}

final class KeychainTokenStore: TokenStoring {
    private let service: String
    private let account: String

    init(
        service: String = Bundle.main.bundleIdentifier ?? "com.local.HazardManagement",
        account: String = "jwt"
    ) {
        self.service = service
        self.account = account
    }

    var token: String? {
        get {
            var query = baseQuery
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne

            var result: CFTypeRef?
            guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
                  let data = result as? Data else {
                return nil
            }
            return String(data: data, encoding: .utf8)
        }
        set {
            guard let newValue, !newValue.isEmpty else {
                SecItemDelete(baseQuery as CFDictionary)
                return
            }

            let data = Data(newValue.utf8)
            let attributes = [kSecValueData as String: data]
            let updateStatus = SecItemUpdate(baseQuery as CFDictionary, attributes as CFDictionary)
            guard updateStatus != errSecSuccess else { return }

            if updateStatus != errSecItemNotFound {
                // Update failed for a reason other than a missing item (e.g. a
                // corrupt or otherwise unusable entry). Remove it before re-adding
                // so we don't silently keep a stale token.
                SecItemDelete(baseQuery as CFDictionary)
            }

            var item = baseQuery
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let addStatus = SecItemAdd(item as CFDictionary, nil)
            if addStatus == errSecDuplicateItem {
                // A stale item still exists; overwrite it with a fresh entry.
                SecItemDelete(baseQuery as CFDictionary)
                SecItemAdd(item as CFDictionary, nil)
            }
        }
    }

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
    }
}
