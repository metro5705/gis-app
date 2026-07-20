import XCTest
@testable import HazardManagement

@MainActor
final class SessionStoreTests: XCTestCase {
    func testLoginPersistsTokenAndConfiguresAuthenticatedRequests() async throws {
        let api = APIClientStub()
        api.loginResult = .success(LoginResponse(token: "new-token", user: .fixture()))
        let tokens = InMemoryTokenStore()
        let session = SessionStore(api: api, tokens: tokens, deviceID: "test-device")

        try await session.login(username: "admin", password: "secret")

        XCTAssertEqual(tokens.token, "new-token")
        XCTAssertEqual(api.authorizationTokens, ["new-token"])
        XCTAssertEqual(session.user?.username, "admin")
    }

    func testChangingServerClearsTokenUserAndPendingAction() async throws {
        let api = APIClientStub()
        api.loginResult = .success(LoginResponse(token: "old-token", user: .fixture()))
        let tokens = InMemoryTokenStore(token: "old-token")
        let session = SessionStore(api: api, tokens: tokens, deviceID: "test-device")
        try await session.login(username: "admin", password: "secret")
        session.pendingAction = .editPoint("point-1")

        await session.serverDidChange()

        XCTAssertNil(tokens.token)
        XCTAssertNil(session.user)
        XCTAssertNil(session.pendingAction)
        XCTAssertNil(api.authorizationTokens.last!)
    }

    func testUnauthorizedClearsSessionButKeepsPendingAction() async {
        let api = APIClientStub()
        api.currentUserResult = .failure(APIError.unauthorized)
        let tokens = InMemoryTokenStore(token: "expired-token")
        let session = SessionStore(api: api, tokens: tokens, deviceID: "test-device")
        session.pendingAction = .createPoint

        await session.restore()

        XCTAssertNil(tokens.token)
        XCTAssertNil(session.user)
        XCTAssertEqual(session.pendingAction, .createPoint)
        XCTAssertEqual(api.authorizationTokens.count, 2)
        XCTAssertEqual(api.authorizationTokens[0], "expired-token")
        XCTAssertNil(api.authorizationTokens[1])
    }

    func testTransportFailureKeepsStoredTokenForRetry() async {
        let api = APIClientStub()
        api.currentUserResult = .failure(APIError.transport("offline"))
        let tokens = InMemoryTokenStore(token: "valid-token")
        let session = SessionStore(api: api, tokens: tokens, deviceID: "test-device")

        await session.restore()

        XCTAssertEqual(tokens.token, "valid-token")
        XCTAssertEqual(session.errorMessage, "offline")
    }

    func testRolePermissionsMatchServerRules() async throws {
        for (role, canCreate, canEdit, canUseAcceptanceMode) in [
            (UserRole.normal, true, false, false),
            (.advanced, true, true, true),
            (.admin, true, true, true)
        ] {
            let api = APIClientStub()
            api.loginResult = .success(LoginResponse(token: "token", user: .fixture(role: role)))
            let session = SessionStore(api: api, tokens: InMemoryTokenStore(), deviceID: "test-device")
            try await session.login(username: "user", password: "secret")
            XCTAssertEqual(session.canCreate, canCreate)
            XCTAssertEqual(session.canEditOrDelete, canEdit)
            XCTAssertEqual(session.canUseAcceptanceMode, canUseAcceptanceMode)
        }
    }

    func testAcceptanceModeIsReadOnlyForAdvancedUsers() async throws {
        let api = APIClientStub()
        api.loginResult = .success(LoginResponse(token: "token", user: .fixture(role: .advanced)))
        let session = SessionStore(api: api, tokens: InMemoryTokenStore(), deviceID: "test-device")

        try await session.login(username: "advanced", password: "secret")

        XCTAssertTrue(session.canCreate(in: .construction))
        XCTAssertTrue(session.canEditOrDelete(in: .construction))
        XCTAssertFalse(session.canCreate(in: .acceptance))
        XCTAssertFalse(session.canEditOrDelete(in: .acceptance))
    }

    func testRequiredPasswordChangeIsPresentedAfterLogin() async throws {
        let api = APIClientStub()
        api.loginResult = .success(LoginResponse(
            token: "token",
            user: .fixture(mustChangePassword: true)
        ))
        let session = SessionStore(api: api, tokens: InMemoryTokenStore(), deviceID: "test-device")

        try await session.login(username: "user", password: "secret")

        XCTAssertTrue(session.isPresentingPasswordChange)
    }

    func testUnauthorizedPasswordChangeClearsSession() async throws {
        let api = APIClientStub()
        api.loginResult = .success(LoginResponse(token: "token", user: .fixture()))
        api.changePasswordResult = .failure(APIError.unauthorized)
        let tokens = InMemoryTokenStore()
        let session = SessionStore(api: api, tokens: tokens, deviceID: "test-device")
        try await session.login(username: "user", password: "secret")

        await XCTAssertThrowsErrorAsync(
            try await session.changePassword(old: "secret", new: "newPass1")
        )

        XCTAssertNil(tokens.token)
        XCTAssertNil(session.user)
    }

    func testPasswordDraftUsesServerPasswordRules() {
        XCTAssertEqual(
            PasswordChangeDraft(oldPassword: "oldPass", newPassword: "123456", confirmation: "123456")
                .validationMessage,
            "新密码不能全部为数字"
        )
        XCTAssertEqual(
            PasswordChangeDraft(oldPassword: "oldPass", newPassword: "abc123", confirmation: "different")
                .validationMessage,
            "两次输入的新密码不一致"
        )
        XCTAssertNil(
            PasswordChangeDraft(oldPassword: "oldPass", newPassword: "abc123", confirmation: "abc123")
                .validationMessage
        )
    }

    func testLoginDraftRequiresCredentialsAndPrivacyConsent() {
        XCTAssertFalse(LoginDraft().canSubmit)
        XCTAssertFalse(LoginDraft(username: "   ", password: "secret", hasAcceptedPrivacyPolicy: true).canSubmit)
        XCTAssertFalse(LoginDraft(username: "admin", password: "", hasAcceptedPrivacyPolicy: true).canSubmit)
        XCTAssertFalse(LoginDraft(username: "admin", password: "secret").canSubmit)
        XCTAssertTrue(LoginDraft(username: " admin ", password: "secret", hasAcceptedPrivacyPolicy: true).canSubmit)
    }
}
