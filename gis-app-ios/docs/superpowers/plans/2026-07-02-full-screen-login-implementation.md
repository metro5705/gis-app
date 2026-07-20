# Full-Screen Login and iPhone Responsive Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the modal login sheet with a keyboard-safe full-screen login experience that uses the App logo and fills every supported iPhone in portrait and landscape.

**Architecture:** Keep `RootDestination` responsible for server connectivity, and derive a separate `RootPresentation` from connectivity plus `SessionStore.user`. Render login as root content when the server is ready but no authenticated user exists; reserve modal presentation only for mandatory password changes. Build the login screen from reusable brand and credential sections inside a geometry-aware scroll container.

**Tech Stack:** Swift 5, SwiftUI, XCTest, Asset Catalogs, iOS 17+, `xcodebuild`, `plutil`, iOS Simulator.

---

The workspace currently has no `.git` directory. Do not initialize a repository or attempt commits without explicit user authorization; each task therefore ends with tests and a file-level checkpoint instead of a commit.

## File map

- Modify `HazardManagement/App/RootView.swift`: derive root presentation, render login as root content, and keep only the password-change sheet.
- Modify `HazardManagement/Features/Auth/SessionStore.swift`: remove obsolete modal-login presentation state.
- Modify `HazardManagement/Features/Settings/SettingsView.swift`: remove the obsolete button that toggles modal login state.
- Modify `HazardManagement/Features/Auth/LoginView.swift`: add `LoginDraft`, focus management, keyboard submission, App Logo branding, and responsive layout.
- Create `HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/Contents.json`: declare a normal image asset usable from SwiftUI.
- Create `HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/AppLogo-1024.png`: reuse the current App icon bitmap.
- Modify `HazardManagement/Info.plist`: add a modern launch-screen declaration and iPhone portrait/landscape orientations.
- Modify `HazardManagementTests/RootFlowTests.swift`: verify root transitions between login and main content.
- Modify `HazardManagementTests/SessionStoreTests.swift`: test login-form validation and remove assertions for deleted modal state.

### Task 1: Make authentication part of root presentation

**Files:**
- Modify: `HazardManagementTests/RootFlowTests.swift:13-34`
- Modify: `HazardManagement/App/RootView.swift:3-192`
- Modify: `HazardManagement/Features/Auth/SessionStore.swift:18-130`
- Modify: `HazardManagement/Features/Settings/SettingsView.swift:109-127`
- Modify: `HazardManagementTests/SessionStoreTests.swift:6-111`

- [ ] **Step 1: Change the existing successful-connect test to require full-screen login presentation**

In `testSuccessfulHealthAndBootstrapShowsMainTabs`, replace the modal-state assertion:

```swift
XCTAssertTrue(model.session.isPresentingLogin)
```

with:

```swift
XCTAssertEqual(model.presentation, .login)
```

Add this test to `RootFlowTests`:

```swift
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
            let login = LoginResponse(
                token: "token",
                user: .fixture()
            )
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
```

- [ ] **Step 2: Run the focused test and verify the new API is missing**

Run:

```bash
xcodebuild test \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16e,OS=26.2' \
  -only-testing:HazardManagementTests/RootFlowTests \
  CODE_SIGNING_ALLOWED=NO
```

Expected: FAIL to compile because `RootFlowModel` has no `presentation` member and `.login` cannot be inferred.

- [ ] **Step 3: Add the root-presentation model**

Add next to `RootDestination` in `RootView.swift`:

```swift
enum RootPresentation: Equatable {
    case checking
    case serverSetup
    case login
    case main
}
```

Add inside `RootFlowModel` after the stored properties:

```swift
var presentation: RootPresentation {
    switch destination {
    case .checking:
        return .checking
    case .serverSetup:
        return .serverSetup
    case .main:
        return session.user == nil ? .login : .main
    }
}
```

- [ ] **Step 4: Render login at the root and retain only the password-change sheet**

Replace `RootView.body` and delete `sessionSheetBinding`:

```swift
var body: some View {
    Group {
        switch flow.presentation {
        case .checking:
            ProgressView("正在连接服务器…")
        case .serverSetup:
            SettingsView(flow: flow, isInitialSetup: true)
        case .login:
            LoginView(session: session)
        case .main:
            MainTabView(flow: flow)
        }
    }
    .task {
        await flow.start()
    }
    .task(id: session.user?.id) {
        if session.user != nil {
            await flow.points.refresh()
        } else {
            flow.points.clear()
        }
    }
    .sheet(isPresented: $session.isPresentingPasswordChange) {
        ChangePasswordView(session: session)
            .interactiveDismissDisabled(session.user?.mustChangePassword == true)
    }
}
```

- [ ] **Step 5: Remove obsolete modal-login state**

In `SessionStore.swift`, delete:

```swift
@Published var isPresentingLogin = false
```

Delete every assignment to `isPresentingLogin`. Keep `requestAuthentication` as:

```swift
func requestAuthentication(for action: PendingProtectedAction) {
    pendingAction = action
}
```

In `SettingsView.accountSection`, remove the unreachable unauthenticated branch:

```swift
} else {
    Button("登录") {
        session.isPresentingLogin = true
    }
}
```

In `SessionStoreTests.swift`, delete the five assertions that read `session.isPresentingLogin`; retain all token, user, pending-action, password-change, and error assertions.

- [ ] **Step 6: Run root-flow and session tests**

Run:

```bash
xcodebuild test \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16e,OS=26.2' \
  -only-testing:HazardManagementTests/RootFlowTests \
  -only-testing:HazardManagementTests/SessionStoreTests \
  CODE_SIGNING_ALLOWED=NO
```

Expected: PASS with zero test failures. The connection test ends at `.login`; login changes presentation to `.main`; logout returns it to `.login`.

### Task 2: Build the focusable responsive login screen

**Files:**
- Modify: `HazardManagementTests/SessionStoreTests.swift`
- Modify: `HazardManagement/Features/Auth/LoginView.swift`

- [ ] **Step 1: Add a failing validation test for the login draft**

Append to `SessionStoreTests`:

```swift
func testLoginDraftRequiresTrimmedUsernameAndPassword() {
    XCTAssertFalse(LoginDraft().canSubmit)
    XCTAssertFalse(LoginDraft(username: "   ", password: "secret").canSubmit)
    XCTAssertFalse(LoginDraft(username: "admin", password: "").canSubmit)
    XCTAssertTrue(LoginDraft(username: " admin ", password: "secret").canSubmit)
}
```

- [ ] **Step 2: Run the test and verify it fails for the intended reason**

Run:

```bash
xcodebuild test \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16e,OS=26.2' \
  -only-testing:HazardManagementTests/SessionStoreTests/testLoginDraftRequiresTrimmedUsernameAndPassword \
  CODE_SIGNING_ALLOWED=NO
```

Expected: FAIL to compile with `cannot find 'LoginDraft' in scope`.

- [ ] **Step 3: Add the draft and focus types**

At the top of `LoginView.swift`, below the import, add:

```swift
struct LoginDraft: Equatable {
    var username = ""
    var password = ""

    var canSubmit: Bool {
        !username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
            !password.isEmpty
    }
}

private enum LoginField: Hashable {
    case username
    case password
}
```

- [ ] **Step 4: Replace `LoginView` with the full-screen responsive implementation**

Use this complete implementation:

```swift
struct LoginView: View {
    @ObservedObject var session: SessionStore

    @State private var draft = LoginDraft()
    @State private var isSubmitting = false
    @State private var errorMessage: String?
    @FocusState private var focusedField: LoginField?

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                responsiveContent(for: proxy.size)
                    .frame(maxWidth: .infinity, minHeight: proxy.size.height)
                    .padding(.horizontal, 24)
                    .padding(.vertical, 24)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color(uiColor: .systemGroupedBackground))
        }
        .task {
            guard focusedField == nil else { return }
            await Task.yield()
            focusedField = .username
        }
    }

    @ViewBuilder
    private func responsiveContent(for size: CGSize) -> some View {
        if size.width > size.height {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 48) {
                    brand
                    credentials
                }
                VStack(spacing: 28) {
                    brand
                    credentials
                }
            }
        } else {
            VStack(spacing: 32) {
                brand
                credentials
            }
        }
    }

    private var brand: some View {
        VStack(spacing: 12) {
            Image("AppLogo")
                .resizable()
                .scaledToFit()
                .frame(width: 96, height: 96)
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                .accessibilityHidden(true)

            Text("隐患管理")
                .font(.largeTitle.bold())

            Text("登录后查看地图和点位")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: 360)
    }

    private var credentials: some View {
        VStack(spacing: 16) {
            TextField("用户名", text: $draft.username)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focusedField, equals: .username)
                .onSubmit { focusedField = .password }
                .loginFieldStyle()
                .accessibilityLabel("用户名")

            SecureField("密码", text: $draft.password)
                .textContentType(.password)
                .submitLabel(.go)
                .focused($focusedField, equals: .password)
                .onSubmit {
                    if draft.canSubmit && !isSubmitting {
                        submit()
                    }
                }
                .loginFieldStyle()
                .accessibilityLabel("密码")

            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.circle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("登录失败：\(errorMessage)")
            }

            Button {
                submit()
            } label: {
                HStack {
                    Spacer()
                    if isSubmitting {
                        ProgressView()
                            .tint(.white)
                    } else {
                        Text("登录")
                            .fontWeight(.semibold)
                    }
                    Spacer()
                }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(!draft.canSubmit || isSubmitting)
            .accessibilityHint("登录隐患管理系统")
        }
        .frame(maxWidth: 420)
    }

    private func submit() {
        guard draft.canSubmit, !isSubmitting else { return }
        isSubmitting = true
        errorMessage = nil
        Task {
            defer { isSubmitting = false }
            do {
                try await session.login(
                    username: draft.username,
                    password: draft.password
                )
            } catch {
                errorMessage = error.localizedDescription
                focusedField = .password
            }
        }
    }
}

private extension View {
    func loginFieldStyle() -> some View {
        padding(.horizontal, 16)
            .frame(minHeight: 52)
            .background(
                Color(uiColor: .secondarySystemGroupedBackground),
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(.gray.opacity(0.25), lineWidth: 1)
            }
    }
}
```

- [ ] **Step 5: Run the focused draft test and both authentication test classes**

Run:

```bash
xcodebuild test \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16e,OS=26.2' \
  -only-testing:HazardManagementTests/RootFlowTests \
  -only-testing:HazardManagementTests/SessionStoreTests \
  CODE_SIGNING_ALLOWED=NO
```

Expected: PASS with zero test failures.

### Task 3: Add the reusable Logo and modern full-screen launch metadata

**Files:**
- Create: `HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/AppLogo-1024.png`
- Create: `HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/Contents.json`
- Modify: `HazardManagement/Info.plist:20-38`

- [ ] **Step 1: Verify the launch and Logo resources are absent**

Run:

```bash
test ! -d HazardManagement/Resources/Assets.xcassets/AppLogo.imageset
! plutil -extract UILaunchScreen xml1 -o - HazardManagement/Info.plist
! plutil -extract 'UISupportedInterfaceOrientations~iphone' json -o - HazardManagement/Info.plist
```

Expected: all three negated checks exit successfully, proving the required resources and metadata do not exist yet.

- [ ] **Step 2: Reuse the existing icon bitmap as a normal image asset**

Create the image-set directory and mechanically copy the existing PNG:

```bash
mkdir -p HazardManagement/Resources/Assets.xcassets/AppLogo.imageset
cp HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png \
  HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/AppLogo-1024.png
```

Create `Contents.json` with:

```json
{
  "images" : [
    {
      "filename" : "AppLogo-1024.png",
      "idiom" : "universal",
      "scale" : "1x"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
```

- [ ] **Step 3: Add launch-screen and iPhone-orientation metadata**

Add these keys before `NSAppTransportSecurity` in `Info.plist`:

```xml
<key>UILaunchScreen</key>
<dict/>
<key>UISupportedInterfaceOrientations~iphone</key>
<array>
    <string>UIInterfaceOrientationPortrait</string>
    <string>UIInterfaceOrientationLandscapeLeft</string>
    <string>UIInterfaceOrientationLandscapeRight</string>
</array>
```

Do not add `UIRequiresFullScreen`; the target is already a native iOS app, and the modern launch declaration is the compatibility-size fix.

- [ ] **Step 4: Validate source and compiled metadata**

Run:

```bash
plutil -lint HazardManagement/Info.plist
test "$(plutil -extract UILaunchScreen json -o - HazardManagement/Info.plist)" = '{}'
test "$(/usr/libexec/PlistBuddy -c 'Print :UISupportedInterfaceOrientations~iphone:0' HazardManagement/Info.plist)" = 'UIInterfaceOrientationPortrait'
test "$(/usr/libexec/PlistBuddy -c 'Print :UISupportedInterfaceOrientations~iphone:1' HazardManagement/Info.plist)" = 'UIInterfaceOrientationLandscapeLeft'
test "$(/usr/libexec/PlistBuddy -c 'Print :UISupportedInterfaceOrientations~iphone:2' HazardManagement/Info.plist)" = 'UIInterfaceOrientationLandscapeRight'
cmp \
  HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png \
  HazardManagement/Resources/Assets.xcassets/AppLogo.imageset/AppLogo-1024.png
```

Expected: `Info.plist: OK`; both tests and `cmp` exit 0.

- [ ] **Step 5: Perform a clean build and inspect the built application**

Run:

```bash
set -o pipefail
xcodebuild \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -sdk iphonesimulator \
  -configuration Debug \
  CODE_SIGNING_ALLOWED=NO \
  clean build 2>&1 | rg -n 'error:|warning:|BUILD (FAILED|SUCCEEDED)'
```

Expected: `BUILD SUCCEEDED` and no `error:` lines.

Then run:

```bash
BUILT_PRODUCTS_DIR=$(xcodebuild -project HazardManagement.xcodeproj -scheme HazardManagement -sdk iphonesimulator -configuration Debug -showBuildSettings | awk -F ' = ' '/ BUILT_PRODUCTS_DIR = / { print $2; exit }')
BUILT_PLIST="$BUILT_PRODUCTS_DIR/隐患管理.app/Info.plist"
plutil -extract UILaunchScreen xml1 -o - "$BUILT_PLIST"
plutil -extract 'UISupportedInterfaceOrientations~iphone' json -o - "$BUILT_PLIST"
```

Expected: an empty launch-screen dictionary and exactly the three approved iPhone orientations.

### Task 4: Run regression and device-size verification

**Files:**
- Verify: all modified source, test, plist, and asset files

- [ ] **Step 1: Run the full unit-test suite**

Run:

```bash
xcodebuild test \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16e,OS=26.2' \
  CODE_SIGNING_ALLOWED=NO
```

Expected: `** TEST SUCCEEDED **` with zero failed tests.

- [ ] **Step 2: Verify the small-screen portrait interaction**

On the iPhone 16e simulator or the connected iPhone, use the already verified server configuration and reach the login screen. Confirm all of the following:

- The application fills the physical display with no compatibility black bars.
- The real App Logo appears above “隐患管理”.
- The username field automatically receives focus and accepts typing.
- Return moves focus to the password field.
- The keyboard does not cover the active field or login button; scrolling remains available.
- Submitting invalid credentials shows an inline error without clearing the username.

Capture a portrait screenshot as verification evidence.

- [ ] **Step 3: Verify large-screen landscape interaction**

Rotate an iPhone 17 Pro Max simulator or the connected iPhone to landscape. Confirm:

- Brand content is on the left and the credentials form is on the right.
- The screen fills the full display and respects the notch and Home Indicator safe areas.
- Both fields accept input, keyboard Return/Go behavior works, and content can scroll when the keyboard reduces height.
- Rotating back to portrait preserves the typed username and password.

Capture a landscape screenshot as verification evidence.

- [ ] **Step 4: Verify enlarged Dynamic Type**

Set the simulator or device text size to an accessibility size, reopen login, and confirm the Logo, headings, fields, error text, and login button remain reachable through scrolling without clipping.

- [ ] **Step 5: Perform the final clean build**

Run:

```bash
set -o pipefail
xcodebuild \
  -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -sdk iphonesimulator \
  -configuration Debug \
  CODE_SIGNING_ALLOWED=NO \
  clean build 2>&1 | rg -n 'error:|warning:|BUILD (FAILED|SUCCEEDED)'
```

Expected: `BUILD SUCCEEDED` and no compilation errors. Report existing unrelated warnings separately rather than claiming warning-free output.
