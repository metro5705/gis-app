import Combine
import Foundation

enum PendingProtectedAction: Equatable {
    case createPoint
    case editPoint(String)
    case upload(String)
}

extension UserRole {
    var canCreatePoints: Bool { true }

    var canEditPoints: Bool {
        self == .advanced || self == .admin
    }
}

@MainActor
final class SessionStore: ObservableObject {
    @Published private(set) var user: UserDTO?
    @Published var isPresentingPasswordChange = false
    @Published var pendingAction: PendingProtectedAction?
    @Published private(set) var errorMessage: String?

    private let api: any APIProviding
    private let tokens: any TokenStoring
    private let deviceID: String

    init(
        api: any APIProviding,
        tokens: any TokenStoring = KeychainTokenStore(),
        deviceID: String? = nil
    ) {
        self.api = api
        self.tokens = tokens
        self.deviceID = deviceID ?? SessionStore.defaultDeviceID()
    }

    var canCreate: Bool { user?.role.canCreatePoints == true }

    var canEditOrDelete: Bool {
        user?.role.canEditPoints == true
    }

    var canUseAcceptanceMode: Bool {
        guard let role = user?.role else { return false }
        return role == .admin || role == .advanced
    }

    func canCreate(in mode: ViewMode) -> Bool {
        guard let role = user?.role, role.canCreatePoints else { return false }
        return mode == .acceptance ? role == .admin : true
    }

    func canEditOrDelete(in mode: ViewMode) -> Bool {
        guard let role = user?.role, role.canEditPoints else { return false }
        return mode == .acceptance ? role == .admin : true
    }

    func login(username: String, password: String) async throws {
        errorMessage = nil
        do {
            let response = try await api.login(
                username: username.trimmingCharacters(in: .whitespacesAndNewlines),
                password: password,
                deviceID: deviceID
            )
            tokens.token = response.token
            await api.setAuthorizationToken(response.token)
            user = response.user
            isPresentingPasswordChange = response.user.mustChangePassword
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func restore() async {
        errorMessage = nil
        guard let token = tokens.token, !token.isEmpty else {
            user = nil
            return
        }

        await api.setAuthorizationToken(token)
        do {
            let response = try await api.currentUser()
            user = response.user
            isPresentingPasswordChange = response.user.mustChangePassword
        } catch APIError.unauthorized {
            await clearSession(keepPendingAction: true)
        } catch {
            user = nil
            isPresentingPasswordChange = false
            errorMessage = error.localizedDescription
        }
    }

    func changePassword(old: String, new: String) async throws {
        errorMessage = nil
        do {
            try await api.changePassword(old: old, new: new)
            user = user?.settingMustChangePassword(false)
            isPresentingPasswordChange = false
        } catch APIError.unauthorized {
            await clearSession(keepPendingAction: true)
            throw APIError.unauthorized
        } catch {
            errorMessage = error.localizedDescription
            throw error
        }
    }

    func requestAuthentication(for action: PendingProtectedAction) {
        pendingAction = action
    }

    func logout() async {
        await clearSession(keepPendingAction: false)
    }

    func serverDidChange() async {
        await clearSession(keepPendingAction: false)
    }

    func authorizationDidFail() async {
        await clearSession(keepPendingAction: true)
    }

    private func clearSession(keepPendingAction: Bool) async {
        tokens.token = nil
        await api.setAuthorizationToken(nil)
        user = nil
        isPresentingPasswordChange = false
        errorMessage = nil
        if !keepPendingAction {
            pendingAction = nil
        }
    }

    nonisolated private static func defaultDeviceID() -> String {
        let key = "mobile_device_id"
        if let existing = UserDefaults.standard.string(forKey: key), !existing.isEmpty {
            return existing
        }
        let value = UUID().uuidString
        UserDefaults.standard.set(value, forKey: key)
        return value
    }
}
