import SwiftUI

enum RootDestination: Equatable {
    case login
    case main
}

enum RootPresentation: Equatable {
    case login
    case main
}

enum RootFlowError: LocalizedError {
    case unhealthyServer
    case unsupportedAPI(Int)

    var errorDescription: String? {
        switch self {
        case .unhealthyServer:
            return "服务器健康检查未通过"
        case let .unsupportedAPI(version):
            return "服务器 API 版本不受支持（版本 \(version)）"
        }
    }
}

@MainActor
final class RootFlowModel: ObservableObject {
    typealias ConnectionTester = (ServerConfiguration) async throws -> HealthResponse

    @Published private(set) var destination: RootDestination
    @Published private(set) var bootstrap: BootstrapResponse?
    @Published private(set) var isConnecting = false
    @Published private(set) var isConnectionReady = false
    @Published var connectionError: String?

    let configurationStore: ServerConfigurationStore
    let session: SessionStore
    let points: PointsStore

    private let apiClient: APIClient
    private let connectionTester: ConnectionTester
    private var hasStarted = false

    var presentation: RootPresentation {
        session.user == nil ? .login : .main
    }

    init(
        configurationStore: ServerConfigurationStore? = nil,
        apiClient: APIClient = APIClient(),
        tokens: any TokenStoring = KeychainTokenStore(),
        connectionTester: ConnectionTester? = nil
    ) {
        let configurationStore = configurationStore ?? ServerConfigurationStore()
        self.configurationStore = configurationStore
        self.apiClient = apiClient
        let session = SessionStore(api: apiClient, tokens: tokens)
        self.session = session
        self.points = PointsStore(
            api: apiClient,
            onAuthorizationFailure: { [weak session] in
                await session?.authorizationDidFail()
            },
            bootstrapLoader: { [apiClient] in
                try await apiClient.bootstrap()
            }
        )
        self.connectionTester = connectionTester ?? { configuration in
            let client = APIClient()
            await client.configure(baseURL: configuration.baseURL, token: nil)
            return try await client.health()
        }
        destination = .login
    }

    func start() async {
        guard !hasStarted else { return }
        hasStarted = true
        await connect()
    }

    func connect() async {
        do {
            try await establishConnection()
        } catch {
            showConnectionFailure(error)
        }
    }

    func test(_ configuration: ServerConfiguration) async throws -> HealthResponse {
        let health = try await connectionTester(configuration)
        guard health.status.lowercased() == "ok" else {
            throw RootFlowError.unhealthyServer
        }
        guard health.apiVersion == 1 else {
            throw RootFlowError.unsupportedAPI(health.apiVersion)
        }
        return health
    }

    func saveAndConnect(_ configuration: ServerConfiguration) async throws {
        let configurationDidChange = configuration != configurationStore.configuration
        try configurationStore.save(configuration)
        if configurationDidChange {
            await session.serverDidChange()
        }

        do {
            try await establishConnection()
        } catch {
            showConnectionFailure(error)
            throw error
        }
    }

    private func establishConnection() async throws {
        guard let configuration = configurationStore.configuration else {
            destination = .login
            return
        }

        destination = .login
        isConnecting = true
        isConnectionReady = false
        connectionError = nil
        defer { isConnecting = false }
        await apiClient.configure(baseURL: configuration.baseURL, token: nil)

        let health = try await apiClient.health()
        guard health.status.lowercased() == "ok" else {
            throw RootFlowError.unhealthyServer
        }
        guard health.apiVersion == 1 else {
            throw RootFlowError.unsupportedAPI(health.apiVersion)
        }

        let bootstrap = try await apiClient.bootstrap()
        guard bootstrap.apiVersion == 1 else {
            throw RootFlowError.unsupportedAPI(bootstrap.apiVersion)
        }
        self.bootstrap = bootstrap
        points.configure(with: bootstrap)
        await session.restore()
        isConnectionReady = true
        destination = .main
    }

    private func showConnectionFailure(_ error: Error) {
        bootstrap = nil
        isConnecting = false
        isConnectionReady = false
        connectionError = error.localizedDescription
        destination = .login
    }
}

struct RootView: View {
    @ObservedObject var flow: RootFlowModel
    @ObservedObject private var session: SessionStore

    init(flow: RootFlowModel) {
        self.flow = flow
        _session = ObservedObject(wrappedValue: flow.session)
    }

    var body: some View {
        Group {
            switch flow.presentation {
            case .login:
                LoginView(flow: flow)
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
}

struct MainTabView: View {
    @ObservedObject var flow: RootFlowModel
    @ObservedObject private var points: PointsStore

    init(flow: RootFlowModel) {
        self.flow = flow
        _points = ObservedObject(wrappedValue: flow.points)
    }

    var body: some View {
        TabView {
            MapScreen(points: points, session: flow.session)
            .tabItem {
                Image(systemName: "map")
                Text("地图")
            }

            PointListScreen(points: points, session: flow.session)
            .tabItem {
                Image(systemName: "list.bullet")
                Text("列表")
            }

            SettingsView(flow: flow, isInitialSetup: false)
                .tabItem {
                    Image(systemName: "gearshape")
                    Text("设置")
                }
        }
        .sheet(isPresented: detailBinding) {
            if let pointID = points.selectedPointID {
                PointDetailSheet(
                    pointID: pointID,
                    points: points,
                    session: flow.session,
                    baseURL: flow.configurationStore.configuration?.baseURL
                )
                .presentationDetents([.medium, .large])
            }
        }
    }

    private var detailBinding: Binding<Bool> {
        Binding(
            get: { points.selectedPointID != nil },
            set: { if !$0 { points.selectedPointID = nil } }
        )
    }
}
