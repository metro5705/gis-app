# “隐患管理” iOS 客户端 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `gis-app-ios/` 中交付可由 Xcode 打开的“隐患管理”SwiftUI 客户端，并为现有 Express 服务增加稳定的移动端握手接口。

**Architecture:** iOS 端采用 SwiftUI + MapKit + URLSession，以 `ServerConfigurationStore`、`SessionStore` 和 `PointsStore` 分别持有连接、会话和点位状态。服务端复用现有认证、点位和媒体路由，只新增健康检查、移动端 bootstrap 及共享媒体限制；Web 端与 NeDB 数据格式保持不变。

**Tech Stack:** Node.js 24、Express 4、`node:test`、Swift 5、SwiftUI、MapKit、Foundation、Security、PhotosUI、XCTest、Xcode 15/16 项目格式。

---

## 执行约束

- 设计规格：`docs/superpowers/specs/2026-06-30-ios-hazard-management-client-design.md`。
- 当前工作目录不是 Git 仓库。不要执行 `git init`；每个任务完成后更新 `progress.md` 作为检查点。若用户之后自行初始化 Git，再按任务边界补提交。
- 当前 Windows 主机没有 Swift/Xcode。每个 Swift 任务都先写 XCTest，并通过 Node 静态契约测试确认测试文件与生产文件的配对；真实 XCTest 红/绿循环必须在 macOS 上用文档中的 `xcodebuild` 命令完成，不能把静态检查描述成编译成功。
- 所有新增服务端行为严格执行 RED → GREEN：先运行单个失败测试，再写最小实现，再运行单测和完整测试集。
- 不修改用户数据库或上传文件；服务端测试使用依赖注入和临时 HTTP server。

## 文件结构锁定

### 服务端

- Create: `lib/mobile-config.js` — API 版本、客户端能力和共享媒体限制。
- Create: `routes/system.js` — `/api/health` 与 `/api/mobile/bootstrap`。
- Modify: `routes/points.js` — 改为引用共享媒体限制。
- Modify: `server.js` — 挂载 system router。
- Modify: `README.md` — 局域网、端口和 iOS 连接说明。
- Test: `tests/mobile-config.test.js`
- Test: `tests/mobile-system-route.test.js`

### iOS 工程

- Create: `gis-app-ios/HazardManagement.xcodeproj/project.pbxproj`
- Create: `gis-app-ios/HazardManagement.xcodeproj/xcshareddata/xcschemes/HazardManagement.xcscheme`
- Create: `gis-app-ios/HazardManagement/Info.plist`
- Create: `gis-app-ios/HazardManagement/HazardManagement.entitlements`
- Create: `gis-app-ios/HazardManagement/App/HazardManagementApp.swift`
- Create: `gis-app-ios/HazardManagement/App/RootView.swift`
- Create: `gis-app-ios/HazardManagement/Core/Configuration/ServerConfiguration.swift`
- Create: `gis-app-ios/HazardManagement/Core/Configuration/ServerConfigurationStore.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/APIClient.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/APIError.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/MultipartFormData.swift`
- Create: `gis-app-ios/HazardManagement/Core/Security/KeychainTokenStore.swift`
- Create: `gis-app-ios/HazardManagement/Models/APIModels.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/SessionStore.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/LoginView.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/ChangePasswordView.swift`
- Create: `gis-app-ios/HazardManagement/Features/Settings/SettingsView.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/PointsStore.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/MapScreen.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/PointListScreen.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/PointDetailSheet.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/PointFormView.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/MediaPicker.swift`
- Create: `gis-app-ios/HazardManagement/Resources/Assets.xcassets/Contents.json`
- Create: `gis-app-ios/HazardManagement/Resources/Assets.xcassets/AccentColor.colorset/Contents.json`
- Create: `gis-app-ios/HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json`
- Create: `gis-app-ios/HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`
- Create: `gis-app-ios/HazardManagementTests/TestSupport.swift`
- Create: `gis-app-ios/HazardManagementTests/ServerConfigurationTests.swift`
- Create: `gis-app-ios/HazardManagementTests/APIClientTests.swift`
- Create: `gis-app-ios/HazardManagementTests/SessionStoreTests.swift`
- Create: `gis-app-ios/HazardManagementTests/RootFlowTests.swift`
- Create: `gis-app-ios/HazardManagementTests/PointsStoreTests.swift`
- Create: `gis-app-ios/HazardManagementTests/PointPresentationTests.swift`
- Create: `gis-app-ios/HazardManagementTests/PointFormTests.swift`
- Create: `gis-app-ios/HazardManagementTests/MultipartFormDataTests.swift`
- Create: `gis-app-ios/README.md`
- Create: `scripts/generate-ios-app-icon.js`
- Test: `tests/ios-project-structure.test.js`
- Test: `tests/ios-app-icon.test.js`

## Task 1: 共享移动端能力与媒体限制

**Files:**
- Create: `tests/mobile-config.test.js`
- Create: `lib/mobile-config.js`
- Modify: `routes/points.js:49-58`

- [ ] **Step 1: 写失败测试**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  API_VERSION,
  SERVICE_NAME,
  MOBILE_CAPABILITIES,
  MAX_IMAGE_SIZE_MB,
  MAX_VIDEO_SIZE_MB,
  MEDIA_STAGE_LIMITS
} = require('../lib/mobile-config');

test('exposes stable mobile capabilities and media limits', () => {
  assert.equal(API_VERSION, 1);
  assert.equal(SERVICE_NAME, 'gis-point-app');
  assert.deepEqual(MOBILE_CAPABILITIES.view_modes, ['construction', 'acceptance']);
  assert.equal(MOBILE_CAPABILITIES.anonymous_browsing, false);
  assert.equal(MOBILE_CAPABILITIES.media_upload, true);
  assert.equal(MOBILE_CAPABILITIES.watermark_parse, true);
  assert.equal(MAX_IMAGE_SIZE_MB, 20);
  assert.equal(MAX_VIDEO_SIZE_MB, 50);
  assert.deepEqual(MEDIA_STAGE_LIMITS, { before: 3, after: 3, acceptance: 9 });
});
```

- [ ] **Step 2: 运行测试确认 RED**

Run: `node --test tests/mobile-config.test.js`  
Expected: FAIL，错误包含 `Cannot find module '../lib/mobile-config'`。

- [ ] **Step 3: 写最小实现**

```js
const API_VERSION = 1;
const SERVICE_NAME = 'gis-point-app';
const MAX_IMAGE_SIZE_MB = 20;
const MAX_VIDEO_SIZE_MB = 50;
const MEDIA_STAGE_LIMITS = Object.freeze({ before: 3, after: 3, acceptance: 9 });
const MOBILE_CAPABILITIES = Object.freeze({
  view_modes: ['construction', 'acceptance'],
  anonymous_browsing: false,
  media_upload: true,
  watermark_parse: true
});

module.exports = {
  API_VERSION,
  SERVICE_NAME,
  MOBILE_CAPABILITIES,
  MAX_IMAGE_SIZE_MB,
  MAX_VIDEO_SIZE_MB,
  MEDIA_STAGE_LIMITS
};
```

在 `routes/points.js` 删除本地的 MB 与阶段限制常量，改为导入上述五个限制值；字节数仍在该路由中由 MB 计算，避免扩大改动面。

- [ ] **Step 4: 运行 GREEN 与回归测试**

Run: `node --test tests/mobile-config.test.js`  
Expected: 1 test PASS。  
Run: `node --test tests/*.test.js`  
Expected: 全部既有测试 PASS，0 fail。

- [ ] **Step 5: 更新检查点**

在 `progress.md` 记录测试数、命令和修改文件。不要初始化 Git。

## Task 2: 健康检查与移动端 bootstrap

**Files:**
- Create: `tests/mobile-system-route.test.js`
- Create: `routes/system.js`
- Modify: `server.js:8-13,89-94`

- [ ] **Step 1: 写 HTTP 契约失败测试**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createSystemRouter } = require('../routes/system');

async function withServer(run) {
  const app = express();
  app.use('/api', createSystemRouter({
    version: '1.0.0-test',
    now: () => new Date('2026-06-30T12:00:00.000Z'),
    getPublicSettings: async () => ({
      marker_colors: { yellow: { outer: '#F0C830', inner: '#F5DC60' } },
      marker_rules: [],
      map_display: { always_show_labels: false }
    })
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const { port } = server.address();
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('GET /api/health is public and stable', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'ok', service: 'gis-point-app', version: '1.0.0-test',
      api_version: 1, server_time: '2026-06-30T12:00:00.000Z'
    });
  });
});

test('GET /api/mobile/bootstrap exposes only mobile public settings', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/api/mobile/bootstrap`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.capabilities.view_modes, ['construction', 'acceptance']);
    assert.deepEqual(body.limits.media_stage_counts, { before: 3, after: 3, acceptance: 9 });
    assert.equal(body.limits.image_mb, 20);
    assert.equal(body.limits.video_mb, 50);
    assert.equal(body.settings.marker_colors.yellow.outer, '#F0C830');
    assert.equal(body.settings.amap, undefined);
  });
});
```

- [ ] **Step 2: 运行测试确认 RED**

Run: `node --test tests/mobile-system-route.test.js`  
Expected: FAIL，错误包含 `Cannot find module '../routes/system'`。

- [ ] **Step 3: 实现可注入 router**

```js
const express = require('express');
const packageJson = require('../package.json');
const settingsLib = require('../lib/system-settings');
const { STATUS_ORDER, STATUS_LABELS, URGENCY_LABELS, ACCEPTANCE_STATUS_ORDER, ACCEPTANCE_STATUS_LABELS } = require('../lib/point-status');
const { API_VERSION, SERVICE_NAME, MOBILE_CAPABILITIES, MAX_IMAGE_SIZE_MB, MAX_VIDEO_SIZE_MB, MEDIA_STAGE_LIMITS } = require('../lib/mobile-config');

function createSystemRouter(options = {}) {
  const router = express.Router();
  const now = options.now || (() => new Date());
  const version = options.version || packageJson.version;
  const getPublicSettings = options.getPublicSettings || settingsLib.getPublicSettings;

  router.get('/health', (_req, res) => res.json({
    status: 'ok', service: SERVICE_NAME, version,
    api_version: API_VERSION, server_time: now().toISOString()
  }));

  router.get('/mobile/bootstrap', async (_req, res, next) => {
    try {
      const publicSettings = await getPublicSettings();
      res.json({
        service: SERVICE_NAME,
        version,
        api_version: API_VERSION,
        server_time: now().toISOString(),
        capabilities: MOBILE_CAPABILITIES,
        limits: {
          image_mb: MAX_IMAGE_SIZE_MB,
          video_mb: MAX_VIDEO_SIZE_MB,
          media_stage_counts: MEDIA_STAGE_LIMITS
        },
        statuses: {
          construction_order: STATUS_ORDER,
          construction_labels: STATUS_LABELS,
          urgency_labels: URGENCY_LABELS,
          acceptance_order: ACCEPTANCE_STATUS_ORDER,
          acceptance_labels: ACCEPTANCE_STATUS_LABELS
        },
        settings: {
          marker_colors: publicSettings.marker_colors,
          marker_rules: publicSettings.marker_rules,
          map_display: publicSettings.map_display
        }
      });
    } catch (error) { next(error); }
  });
  return router;
}

module.exports = createSystemRouter();
module.exports.createSystemRouter = createSystemRouter;
```

在 `server.js` 引入 `systemRoutes`，并在认证中间件之后、其他 API routes 之前执行 `app.use('/api', systemRoutes)`。两个 handler 自身不要求登录。

- [ ] **Step 4: 运行 GREEN 与完整回归**

Run: `node --test tests/mobile-system-route.test.js`  
Expected: 2 tests PASS。  
Run: `node --test tests/*.test.js`  
Expected: 全部 PASS，0 fail。

- [ ] **Step 5: 手工 HTTP 冒烟**

启动 `npm start`，另一个终端运行：

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3000/api/mobile/bootstrap
```

Expected: 第一条 `status` 为 `ok`；第二条包含 `capabilities`、`limits`、`statuses`、`settings`，不包含 `amap.security_code`。

## Task 3: Xcode 工程骨架与静态契约

**Files:**
- Create: `tests/ios-project-structure.test.js`
- Create: `gis-app-ios/HazardManagement.xcodeproj/project.pbxproj`
- Create: `gis-app-ios/HazardManagement.xcodeproj/xcshareddata/xcschemes/HazardManagement.xcscheme`
- Create: `gis-app-ios/HazardManagement/Info.plist`
- Create: `gis-app-ios/HazardManagement/HazardManagement.entitlements`
- Create: `gis-app-ios/HazardManagement/App/HazardManagementApp.swift`
- Create: `gis-app-ios/HazardManagement/App/RootView.swift`
- Create: asset catalog metadata files listed in the file map

- [ ] **Step 1: 写工程结构失败测试**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'gis-app-ios');

const required = [
  'HazardManagement.xcodeproj/project.pbxproj',
  'HazardManagement.xcodeproj/xcshareddata/xcschemes/HazardManagement.xcscheme',
  'HazardManagement/Info.plist',
  'HazardManagement/App/HazardManagementApp.swift',
  'HazardManagement/App/RootView.swift',
  'HazardManagement/Resources/Assets.xcassets/Contents.json',
  'HazardManagement/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json'
];

test('contains an Xcode app and test project for 隐患管理', () => {
  required.forEach(file => assert.equal(fs.existsSync(path.join(root, file)), true, file));
  const pbx = fs.readFileSync(path.join(root, required[0]), 'utf8');
  assert.match(pbx, /PBXNativeTarget.*HazardManagement/s);
  assert.match(pbx, /PBXNativeTarget.*HazardManagementTests/s);
  assert.match(pbx, /IPHONEOS_DEPLOYMENT_TARGET = 17\.0/);
  assert.match(pbx, /PRODUCT_BUNDLE_IDENTIFIER = com\.local\.HazardManagement/);
  const plist = fs.readFileSync(path.join(root, required[2]), 'utf8');
  assert.match(plist, /<string>隐患管理<\/string>/);
});
```

- [ ] **Step 2: 运行测试确认 RED**

Run: `node --test tests/ios-project-structure.test.js`  
Expected: FAIL，第一个缺失文件是 `project.pbxproj`。

- [ ] **Step 3: 创建最小可打开工程**

`project.pbxproj` 必须包含两个 native target：

```text
HazardManagement
  productType = "com.apple.product-type.application"
  SWIFT_VERSION = 5.0
  IPHONEOS_DEPLOYMENT_TARGET = 17.0
  PRODUCT_BUNDLE_IDENTIFIER = com.local.HazardManagement
  INFOPLIST_FILE = HazardManagement/Info.plist
  CODE_SIGN_ENTITLEMENTS = HazardManagement/HazardManagement.entitlements
  ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon

HazardManagementTests
  productType = "com.apple.product-type.bundle.unit-test"
  TEST_HOST = "$(BUILT_PRODUCTS_DIR)/隐患管理.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/隐患管理"
  BUNDLE_LOADER = "$(TEST_HOST)"
```

共享 scheme 的 BuildAction 同时构建 App 与 Tests，TestAction 引用 `HazardManagementTests`。初始 App 代码保持可编译：

```swift
import SwiftUI

@main
struct HazardManagementApp: App {
    var body: some Scene { WindowGroup { RootView() } }
}

struct RootView: View {
    var body: some View { Text("隐患管理") }
}
```

- [ ] **Step 4: 运行静态 GREEN**

Run: `node --test tests/ios-project-structure.test.js`  
Expected: PASS。

- [ ] **Step 5: macOS 骨架构建检查**

Run on macOS: `xcodebuild -project gis-app-ios/HazardManagement.xcodeproj -scheme HazardManagement -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build`  
Expected: `** BUILD SUCCEEDED **`。当前 Windows 执行阶段记录为“未运行：缺少 xcodebuild”，不能写 PASS。

## Task 4: 服务器地址建模、校验与持久化

**Files:**
- Create: `gis-app-ios/HazardManagementTests/ServerConfigurationTests.swift`
- Create: `gis-app-ios/HazardManagement/Core/Configuration/ServerConfiguration.swift`
- Create: `gis-app-ios/HazardManagement/Core/Configuration/ServerConfigurationStore.swift`
- Modify: `tests/ios-project-structure.test.js`
- Modify: `project.pbxproj` file references/build phases

- [ ] **Step 1: 先写 XCTest**

```swift
import XCTest
@testable import HazardManagement

final class ServerConfigurationTests: XCTestCase {
    func testBuildsHTTPIPv4URL() throws {
        let value = try ServerConfiguration(scheme: .http, host: " 192.168.1.20 ", port: 3000)
        XCTAssertEqual(value.baseURL.absoluteString, "http://192.168.1.20:3000")
    }

    func testBuildsBracketedIPv6URL() throws {
        let value = try ServerConfiguration(scheme: .http, host: "fe80::1", port: 3000)
        XCTAssertEqual(value.baseURL.host, "fe80::1")
    }

    func testRejectsPathAndInvalidPort() {
        XCTAssertThrowsError(try ServerConfiguration(scheme: .https, host: "host/path", port: 443))
        XCTAssertThrowsError(try ServerConfiguration(scheme: .http, host: "host", port: 0))
    }
}
```

- [ ] **Step 2: 静态 RED 与 macOS RED**

先把两个新 Swift 路径加入 Node required 数组，运行 `node --test tests/ios-project-structure.test.js`。  
Expected: FAIL，缺少 `ServerConfiguration.swift`。  
On macOS before implementation run: `xcodebuild -project gis-app-ios/HazardManagement.xcodeproj -scheme HazardManagement -destination 'platform=iOS Simulator,name=iPhone 16 Pro' test`  
Expected: compile FAIL，找不到 `ServerConfiguration`。

- [ ] **Step 3: 实现最小模型和 store**

```swift
enum ServerScheme: String, Codable, CaseIterable { case http, https }

enum ServerConfigurationError: Error { case invalidAddress, persistenceFailed }

struct ServerConfiguration: Codable, Equatable, Sendable {
    let scheme: ServerScheme
    let host: String
    let port: Int

    init(scheme: ServerScheme, host: String, port: Int) throws {
        let normalized = host.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalized.isEmpty, !normalized.contains("/"), (1...65535).contains(port) else {
            throw ServerConfigurationError.invalidAddress
        }
        var components = URLComponents()
        components.scheme = scheme.rawValue
        components.host = normalized
        components.port = port
        guard components.url != nil else { throw ServerConfigurationError.invalidAddress }
        self.scheme = scheme; self.host = normalized; self.port = port
    }

    var baseURL: URL {
        var components = URLComponents()
        components.scheme = scheme.rawValue; components.host = host; components.port = port
        return components.url!
    }
}

@MainActor
final class ServerConfigurationStore: ObservableObject {
    @Published private(set) var configuration: ServerConfiguration?
    private let defaults: UserDefaults
    private static let key = "server_configuration"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.key) {
            configuration = try? JSONDecoder().decode(ServerConfiguration.self, from: data)
        }
    }

    func save(_ value: ServerConfiguration) throws {
        guard let data = try? JSONEncoder().encode(value) else {
            throw ServerConfigurationError.persistenceFailed
        }
        defaults.set(data, forKey: Self.key)
        configuration = value
    }

    func clear() {
        defaults.removeObject(forKey: Self.key)
        configuration = nil
    }
}
```

错误枚举只有 `invalidAddress` 和 `persistenceFailed`，不增加未使用的配置选项。

- [ ] **Step 4: 运行 GREEN**

Run: `node --test tests/ios-project-structure.test.js`  
Expected: PASS。  
On macOS: `xcodebuild -project gis-app-ios/HazardManagement.xcodeproj -scheme HazardManagement -destination 'platform=iOS Simulator,name=iPhone 16 Pro' test`  
Expected: `ServerConfigurationTests` 3 tests PASS。

## Task 5: API 模型、请求与 multipart

**Files:**
- Create: `gis-app-ios/HazardManagementTests/APIClientTests.swift`
- Create: `gis-app-ios/HazardManagement/Models/APIModels.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/APIError.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/APIClient.swift`
- Create: `gis-app-ios/HazardManagement/Core/Networking/MultipartFormData.swift`
- Create: `gis-app-ios/HazardManagementTests/TestSupport.swift`
- Modify: project references and Node structure test

- [ ] **Step 1: 写 URLProtocol 驱动的失败测试**

```swift
final class APIClientTests: XCTestCase {
  private func makeClient() async throws -> APIClient {
    let configuration = try ServerConfiguration(scheme: .http, host: "192.168.1.20", port: 3000)
    let client = APIClient(session: makeTestSession())
    await client.configure(baseURL: configuration.baseURL, token: nil)
    return client
  }

  func testHealthUsesConfiguredBaseURL() async throws {
    URLProtocolStub.handler = { request in
        XCTAssertEqual(request.url?.absoluteString, "http://192.168.1.20:3000/api/health")
        let data = #"{"status":"ok","service":"gis-point-app","version":"1.0.0","api_version":1,"server_time":"2026-06-30T12:00:00.000Z"}"#.data(using: .utf8)!
        return (HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type":"application/json"])!, data)
    }
    let client = try await makeClient()
    let result = try await client.health()
    XCTAssertEqual(result.status, "ok")
  }

  func testUnauthorizedMapsToTypedError() async throws {
    URLProtocolStub.statusCode = 401
    let client = try await makeClient()
    await XCTAssertThrowsErrorAsync(try await client.currentUser()) { error in
        XCTAssertEqual(error as? APIError, .unauthorized)
    }
  }
}
```

同一测试文件增加：重复 query items、登录解码、点位详情媒体数组、multipart boundary/header 的断言。

- [ ] **Step 2: 运行 RED**

Node 静态测试加入五个文件后运行，Expected: FAIL，首先缺少 `APIModels.swift`。  
On macOS run `xcodebuild -project gis-app-ios/HazardManagement.xcodeproj -scheme HazardManagement -destination 'platform=iOS Simulator,name=iPhone 16 Pro' test`  
Expected: compile FAIL，找不到 `APIClient`。

- [ ] **Step 3: 实现稳定 API 表面**

```swift
protocol APIProviding: Sendable {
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

    func configure(baseURL: URL?, token: String?) { self.baseURL = baseURL; self.token = token }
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
```

`request` 使用 `URLComponents` 和重复 `URLQueryItem`，只向当前 `baseURL` 加 `Authorization: Bearer`。非 2xx 先解码 `{ "error": String }`，再映射为 `APIError.unauthorized`、`.forbidden(message)`、`.validation(message)`、`.server(message)` 或 `.transport`。模型字段与现有 API 一一对应，服务端可能缺失的字段使用 optional/default custom decoder。

`TestSupport.swift` 必须提供可复用但仅存在于 test target 的 `URLProtocolStub`、`makeTestSession()`、`XCTAssertThrowsErrorAsync`、`APIClientStub: APIProviding`、`InMemoryTokenStore` 以及 `HealthResponse.fixture`、`PointDTO.fixture(...)`。`APIClientStub` 的每个协议方法都有默认返回值，并允许测试通过 closure 覆盖 health、currentUser、points 和 uploadMedia；这样后续测试引用的 fixture 与 fake 均有唯一来源。

- [ ] **Step 4: 运行 GREEN**

Run Node structure test: PASS。  
On macOS run `xcodebuild -project gis-app-ios/HazardManagement.xcodeproj -scheme HazardManagement -destination 'platform=iOS Simulator,name=iPhone 16 Pro' test`  
Expected: `APIClientTests` 全部 PASS。

## Task 6: Keychain 会话、登录与改密

**Files:**
- Create: `gis-app-ios/HazardManagementTests/SessionStoreTests.swift`
- Create: `gis-app-ios/HazardManagement/Core/Security/KeychainTokenStore.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/SessionStore.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/LoginView.swift`
- Create: `gis-app-ios/HazardManagement/Features/Auth/ChangePasswordView.swift`
- Modify: project and structure test

- [ ] **Step 1: 写 session 失败测试**

```swift
@MainActor
func testChangingServerClearsToken() async throws {
    let tokens = InMemoryTokenStore(token: "old-token")
    let session = SessionStore(api: api, tokens: tokens)
    await session.serverDidChange()
    XCTAssertNil(tokens.token)
    XCTAssertNil(session.user)
}

@MainActor
func testUnauthorizedClearsSessionButKeepsPendingAction() async {
    let unauthorizedAPI = APIClientStub()
    unauthorizedAPI.currentUserResult = .failure(APIError.unauthorized)
    let session = SessionStore(api: unauthorizedAPI, tokens: tokens)
    session.pendingAction = .createPoint
    await session.restore()
    XCTAssertNil(session.user)
    XCTAssertEqual(session.pendingAction, .createPoint)
    XCTAssertTrue(session.isPresentingLogin)
}
```

- [ ] **Step 2: 运行 RED**

Node structure test Expected: FAIL，缺少 `KeychainTokenStore.swift`。  
macOS XCTest Expected: compile FAIL，找不到 `SessionStore`。

- [ ] **Step 3: 实现最小会话状态**

```swift
protocol TokenStoring { var token: String? { get set } }

enum PendingProtectedAction: Equatable { case createPoint, editPoint(String), upload(String) }

@MainActor
final class SessionStore: ObservableObject {
    @Published private(set) var user: UserDTO?
    @Published var isPresentingLogin = false
    @Published var pendingAction: PendingProtectedAction?

    var canCreate: Bool { user != nil }
    var canEditOrDelete: Bool { user?.role == .advanced || user?.role == .admin }

    func login(username: String, password: String) async throws
    func restore() async
    func changePassword(old: String, new: String) async throws
    func logout() async
    func serverDidChange() async
}
```

`KeychainTokenStore` 使用 Security framework 的 `SecItemCopyMatching`、`SecItemAdd`、`SecItemUpdate` 和 `SecItemDelete`，service 固定为 bundle identifier，account 固定为 `jwt`。`LoginView` 只有用户名、密码、错误和提交按钮；`ChangePasswordView` 按现有 6–20 位且不能全数字规则先做客户端提示，服务端仍为最终权威。

- [ ] **Step 4: 运行 GREEN**

Run structure test: PASS。  
On macOS: `SessionStoreTests` PASS，App target build PASS。

## Task 7: 首次连接、设置页与根导航

**Files:**
- Create: `gis-app-ios/HazardManagementTests/RootFlowTests.swift`
- Modify: `HazardManagementApp.swift`
- Modify: `RootView.swift`
- Create: `Features/Settings/SettingsView.swift`
- Modify: `Info.plist`

- [ ] **Step 1: 写首次连接状态测试**

```swift
@MainActor
func testMissingConfigurationShowsSettings() {
    let model = RootFlowModel(configuration: nil)
    XCTAssertEqual(model.destination, .serverSetup)
}

@MainActor
func testSuccessfulHealthShowsMainTabs() async {
    let validConfiguration = try! ServerConfiguration(scheme: .http, host: "192.168.1.20", port: 3000)
    let model = RootFlowModel(configuration: validConfiguration, healthCheck: { .fixture })
    await model.connect()
    XCTAssertEqual(model.destination, .main)
}
```

- [ ] **Step 2: 运行 RED**

Expected static FAIL for missing `SettingsView.swift`; macOS compile FAIL for `RootFlowModel`。

- [ ] **Step 3: 实现根状态机与设置表单**

```swift
enum RootDestination: Equatable { case checking, serverSetup, main }

@MainActor
final class RootFlowModel: ObservableObject {
    @Published private(set) var destination: RootDestination
    @Published var connectionError: String?
    func connect() async
}

struct RootView: View {
    var body: some View {
        switch flow.destination {
        case .checking: ProgressView("正在连接服务器…")
        case .serverSetup: SettingsView(isInitialSetup: true)
        case .main: MainTabView()
        }
    }
}
```

`MainTabView` 只有地图、列表、设置三个 tab。设置页输入协议、host 和 port；“测试连接”调用临时配置的 `/api/health`，成功后才启用“保存并连接”。更换 base URL 时调用 `session.serverDidChange()`。

- [ ] **Step 4: 运行 GREEN**

Run Node structure test: PASS。  
On macOS: `RootFlowTests` PASS，App build PASS。

## Task 8: 点位状态、筛选与共享 store

**Files:**
- Create: `gis-app-ios/HazardManagementTests/PointsStoreTests.swift`
- Create: `gis-app-ios/HazardManagement/Features/Points/PointsStore.swift`
- Modify: `Models/APIModels.swift`

- [ ] **Step 1: 写筛选与保留旧数据测试**

```swift
@MainActor
func testSearchMatchesNameReporterRemarkAndStatus() {
    let store = PointsStore(api: api)
    store.points = [.fixture(name: "东区井盖", reporter: "张工", remark: "维护派单", color: "yellow")]
    for term in ["东区", "张工", "维护", "待整改"] {
        store.searchText = term
        XCTAssertEqual(store.visiblePoints.count, 1)
    }
}

@MainActor
func testRefreshFailureKeepsPreviousPoints() async {
    let failingAPI = APIClientStub()
    failingAPI.pointsResult = .failure(APIError.transport)
    let store = PointsStore(api: failingAPI)
    store.points = [.fixture]
    await store.refresh()
    XCTAssertEqual(store.points, [.fixture])
    XCTAssertNotNil(store.errorMessage)
}
```

- [ ] **Step 2: 运行 RED**

Expected static FAIL for `PointsStore.swift`; macOS compile FAIL for missing type。

- [ ] **Step 3: 实现共享状态**

```swift
enum ViewMode: String, Codable, CaseIterable { case construction, acceptance }

@MainActor
final class PointsStore: ObservableObject {
    @Published var mode: ViewMode = .construction
    @Published var selectedColors: Set<String> = []
    @Published var selectedUrgencies: Set<String> = []
    @Published var searchText = ""
    @Published private(set) var points: [PointDTO] = []
    @Published var selectedPointID: String?
    @Published var errorMessage: String?

    var visiblePoints: [PointDTO] {
        let term = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !term.isEmpty else { return points }
        return points.filter { point in
            [point.name, point.reporter, point.remark, point.localizedStatus]
                .joined(separator: " ")
                .localizedCaseInsensitiveContains(term)
        }
    }
    func refresh() async
    func loadDetail(id: String) async throws -> PointDTO
}
```

状态中文显示使用客户端稳定映射；bootstrap 颜色用于标记外观。模式或服务端筛选改变时请求服务端，纯搜索只过滤当前数组。

- [ ] **Step 4: 运行 GREEN**

Run static PASS；macOS `PointsStoreTests` PASS。

## Task 9: 地图、列表与详情抽屉

**Files:**
- Create: `Features/Points/MapScreen.swift`
- Create: `Features/Points/PointListScreen.swift`
- Create: `Features/Points/PointDetailSheet.swift`
- Create: `HazardManagementTests/PointPresentationTests.swift`
- Modify: project and structure test

- [ ] **Step 1: 写展示映射失败测试**

```swift
func testMarkerStyleUsesBootstrapColorAndStableFallback() {
    let fixtureColors = ["yellow": MarkerColor(outer: "#F0C830", inner: "#F5DC60")]
    XCTAssertEqual(MarkerStyle.resolve(key: "yellow", colors: fixtureColors).outerHex, "#F0C830")
    XCTAssertEqual(MarkerStyle.resolve(key: "unknown", colors: [:]).outerHex, "#6B7280")
}

func testMediaURLCannotEscapeConfiguredServer() {
    let baseURL = URL(string: "http://192.168.1.20:3000")!
    let url = MediaURLBuilder(baseURL: baseURL).url(filename: "../secret")
    XCTAssertNil(url)
}
```

- [ ] **Step 2: 运行 RED**

Expected static FAIL for `MapScreen.swift`; macOS compile FAIL for `MarkerStyle`。

- [ ] **Step 3: 实现三屏共享选择状态**

```swift
struct MapScreen: View {
    @EnvironmentObject var points: PointsStore
    @State private var position: MapCameraPosition = .automatic
    var body: some View {
        Map(position: $position, selection: $points.selectedPointID) {
            ForEach(points.visiblePoints) { point in
                Annotation(point.name, coordinate: point.coordinate) { PointMarker(point: point) }
                    .tag(point.id)
            }
            UserAnnotation()
        }
        .safeAreaInset(edge: .top) { MapFilterBar() }
        .sheet(isPresented: Binding(
            get: { points.selectedPointID != nil },
            set: { if !$0 { points.selectedPointID = nil } }
        )) {
            if let id = points.selectedPointID { PointDetailSheet(pointID: id) }
        }
    }
}
```

列表使用同一 `visiblePoints` 并设置同一 `selectedPointID`。详情页分组显示 `before_images`、`after_images`、`acceptance_images`；图片用 `AsyncImage`，视频用 `VideoPlayer`，URL 必须来自 `MediaURLBuilder` 对安全 filename 的拼接。

- [ ] **Step 4: 运行 GREEN**

Run static PASS；macOS presentation tests PASS，App build PASS。

## Task 10: 点位新增、编辑与删除

**Files:**
- Create: `Features/Points/PointFormView.swift`
- Create: `HazardManagementTests/PointFormTests.swift`
- Modify: `MapScreen.swift`, `PointDetailSheet.swift`, `PointsStore.swift`

- [ ] **Step 1: 写表单和角色失败测试**

```swift
func testPointInputRequiresNameAndFiniteCoordinates() {
    XCTAssertFalse(PointDraft(name: "", lng: 116, lat: 39).isValid)
    XCTAssertFalse(PointDraft(name: "A", lng: .nan, lat: 39).isValid)
    XCTAssertTrue(PointDraft(name: "A", lng: 116.397, lat: 39.908).isValid)
}

func testAdvancedAndAdminCanEditButNormalCannot() {
    XCTAssertFalse(UserRole.normal.canEditPoints)
    XCTAssertTrue(UserRole.advanced.canEditPoints)
    XCTAssertTrue(UserRole.admin.canEditPoints)
}
```

- [ ] **Step 2: 运行 RED**

Expected static FAIL for `PointFormView.swift`; macOS compile FAIL for `PointDraft`。

- [ ] **Step 3: 实现最小表单**

表单字段严格对应现有 API：name、color/acceptance_status、urgency、lng、lat、reporter、remark、region（仅管理员可编辑）、acceptance_workload。新建成功追加/刷新；编辑成功替换当前点位；删除前用 confirmation dialog，成功后关闭详情并刷新。

```swift
struct PointDraft: Equatable {
    var name = ""; var color = "blue"; var urgency = "minor"
    var lng: Double?; var lat: Double?; var reporter = ""; var remark = ""
    var isValid: Bool {
        !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        && lng?.isFinite == true && lat?.isFinite == true
    }
}
```

普通用户仅可新建；高级用户和管理员可编辑、删除。所有按钮显示仍以 `SessionStore` 为准，服务端 403 是最终保护。

- [ ] **Step 4: 运行 GREEN**

Run static PASS；macOS form tests PASS，App build PASS。

## Task 11: 相机/相册、分阶段上传与水印建点

**Files:**
- Create: `Features/Points/MediaPicker.swift`
- Create: `HazardManagementTests/MultipartFormDataTests.swift`
- Modify: `PointDetailSheet.swift`, `PointFormView.swift`, `PointsStore.swift`

- [ ] **Step 1: 写 multipart 与队列失败测试**

```swift
func testMultipartIncludesFileStageAndClosingBoundary() {
    let form = MultipartFormData(boundary: "BOUNDARY")
    form.addField(name: "stage", value: "before")
    form.addFile(name: "image", filename: "photo.jpg", mimeType: "image/jpeg", data: Data([1,2,3]))
    let text = String(decoding: form.data, as: UTF8.self)
    XCTAssertTrue(text.contains("name=\"stage\""))
    XCTAssertTrue(text.contains("filename=\"photo.jpg\""))
    XCTAssertTrue(text.hasSuffix("--BOUNDARY--\r\n"))
}

@MainActor
func testRetryOnlyRequeuesFailedUpload() async {
    let apiFailingSecondItem = APIClientStub()
    apiFailingSecondItem.uploadFailuresBeforeSuccess = ["1": 0, "2": 1]
    let queue = MediaUploadQueue(api: apiFailingSecondItem)
    await queue.upload([.fixture1, .fixture2])
    XCTAssertEqual(queue.items.map(\.state), [.succeeded, .failed])
    await queue.retryFailed()
    XCTAssertEqual(api.uploadedIDs, ["1", "2", "2"])
}
```

- [ ] **Step 2: 运行 RED**

Expected static FAIL for `MediaPicker.swift`; macOS multipart/queue compile FAIL。

- [ ] **Step 3: 实现媒体选择与上传**

```swift
struct MediaPayload: Identifiable, Sendable {
    let id: UUID
    let data: Data
    let filename: String
    let mimeType: String
}

enum MediaStage: String, Codable, CaseIterable { case before, after, acceptance }

@MainActor
final class MediaUploadQueue: ObservableObject {
    @Published private(set) var items: [UploadItem] = []
    func upload(_ payloads: [MediaPayload], pointID: String, stage: MediaStage) async
    func retryFailed() async
}
```

`PhotosPicker` 接受 image/video；`UIImagePickerController` 包装器提供 camera image/video。图片转 JPEG，视频读取临时 URL data；在加入队列前按 bootstrap 的 20/50 MB 限制和阶段数量限制校验。水印入口只接受图片，调用 `/parse-watermark-image` 后把结果写入 `PointDraft`，用户确认后再创建。

- [ ] **Step 4: 运行 GREEN**

Run static PASS；macOS multipart/queue tests PASS，App build PASS。

## Task 12: 图标、隐私配置与资源验证

**Files:**
- Create: `tests/ios-app-icon.test.js`
- Create: `scripts/generate-ios-app-icon.js`
- Create: `AppIcon-1024.png`
- Modify: `AppIcon.appiconset/Contents.json`
- Modify: `Info.plist`

- [ ] **Step 1: 写图标失败测试**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Jimp = require('jimp');
const { generateIcon } = require('../scripts/generate-ios-app-icon');

test('renders pin_yellow.svg on an opaque white 1024 canvas', async () => {
  const source = path.join(__dirname, '..', 'public/assets/markers/pin_yellow.svg');
  const output = path.join(__dirname, 'tmp-app-icon.png');
  await generateIcon(source, output);
  const icon = await Jimp.read(output);
  assert.equal(icon.bitmap.width, 1024);
  assert.equal(icon.bitmap.height, 1024);
  assert.equal(icon.getPixelColor(0, 0), 0xffffffff);
  assert.equal(icon.hasAlpha(), false);
});
```

测试 `after` 中删除 `tmp-app-icon.png`。

- [ ] **Step 2: 运行 RED**

Run: `node --test tests/ios-app-icon.test.js`  
Expected: FAIL，找不到 `generate-ios-app-icon`。

- [ ] **Step 3: 实现确定性渲染器**

脚本读取 SVG，验证 viewBox、rect 与两个 circle 的坐标和 fill；在 4096×4096 白底上按同一比例绘制圆、圆角杆和高光，再用 bicubic 缩小到 1024。输出前移除 alpha。公开 `generateIcon(source, output)`，命令行模式把正式文件写到 AppIcon asset 目录。不要重新设计或更换颜色。

`Contents.json` 使用一个 iOS universal 1024 icon：

```json
{
  "images": [{
    "filename": "AppIcon-1024.png",
    "idiom": "universal",
    "platform": "ios",
    "size": "1024x1024"
  }],
  "info": { "author": "xcode", "version": 1 }
}
```

`Info.plist` 添加：`CFBundleDisplayName=隐患管理`、本地网络、相机、照片库、位置用途说明，以及 `NSAppTransportSecurity/NSAllowsLocalNetworking=true`；不得添加 `NSAllowsArbitraryLoads=true`。

- [ ] **Step 4: 运行 GREEN**

Run: `node --test tests/ios-app-icon.test.js tests/ios-project-structure.test.js`  
Expected: 全部 PASS。  
使用本地图片检查工具确认白底、不透明、标记居中且未裁切。

## Task 13: 文档、端到端静态检查与最终回归

**Files:**
- Create: `gis-app-ios/README.md`
- Modify: `README.md`
- Modify: `tests/ios-project-structure.test.js`
- Modify: `task_plan.md`, `progress.md`, `findings.md`

- [ ] **Step 1: 扩展静态验收测试**

让 `ios-project-structure.test.js` 枚举最终 Swift 文件，确认每个文件都出现在 `project.pbxproj` 的 file reference 和正确 build phase；同时断言：

```js
assert.match(plist, /NSLocalNetworkUsageDescription/);
assert.match(plist, /NSCameraUsageDescription/);
assert.match(plist, /NSPhotoLibraryUsageDescription/);
assert.match(plist, /NSLocationWhenInUseUsageDescription/);
assert.doesNotMatch(plist, /<key>NSAllowsArbitraryLoads<\/key>\s*<true\/>/);
assert.match(readme, /xcodebuild -project HazardManagement\.xcodeproj/);
```

- [ ] **Step 2: 运行测试确认 RED**

在文档尚未创建时运行 `node --test tests/ios-project-structure.test.js`。  
Expected: FAIL，缺少 `gis-app-ios/README.md` 或构建命令。

- [ ] **Step 3: 写运行说明**

`gis-app-ios/README.md` 必须包含：

- Xcode 打开 `HazardManagement.xcodeproj`。
- 修改签名 Team 和 bundle identifier。
- iPhone 与服务器处于同一网络，填写服务器实际局域网 IP，不填写 `localhost`。
- HTTP 仅用于受信局域网，生产使用 HTTPS。
- 相机、照片、位置和本地网络权限的用途。
- macOS 构建与测试命令：

```bash
xcodebuild -project HazardManagement.xcodeproj \
  -scheme HazardManagement \
  -destination 'platform=iOS Simulator,name=iPhone 16 Pro' \
  test
```

根 README 只追加 iOS 客户端入口和服务端局域网启动说明，不改写既有章节。

- [ ] **Step 4: 运行所有可用验证**

Run: `node --test tests/*.test.js`  
Expected: 全部 PASS，0 fail。  
Run: `node --check server.js routes/system.js lib/mobile-config.js scripts/generate-ios-app-icon.js`  
Expected: exit 0。  
Run: `node --test tests/ios-project-structure.test.js tests/ios-app-icon.test.js`  
Expected: 全部 PASS。

- [ ] **Step 5: 在 macOS 执行最终验证**

Run from `gis-app-ios/`: the README `xcodebuild` command。  
Expected: `** TEST SUCCEEDED **`，所有 XCTest 0 failures。若执行机器没有 `iPhone 16 Pro` 模拟器，先运行 `xcrun simctl list devices available`，选择一个可用的 iOS 17+ iPhone 名称，仅替换 destination 名称。

- [ ] **Step 6: 对照规格逐项验收**

逐条核对规格第 3、4、6、8、9、10 节。任何未实现项必须记录为缺口，不能仅凭 Node 测试通过宣称 iOS App 完成。将当前环境实际执行的命令、通过数和 macOS 未执行项写入 `progress.md`。

## 计划自审清单

- [x] 服务端健康检查、bootstrap、共享限制均有失败测试和回归命令。
- [x] iOS 设置、会话、网络、点位、地图、CRUD、媒体、水印、图标和权限均有明确文件与测试任务。
- [x] 管理后台、批量操作和离线写队列没有被加入。
- [x] App 名称和 `pin_yellow.svg` 白底图标要求有自动化断言。
- [x] Windows 静态检查与 macOS Xcode 编译的证据边界明确。
- [x] 没有占位内容、未展开的方法体或省略参数的命令。
