import Foundation
import SwiftUI

private enum ConnectionTestState: Equatable {
    case idle
    case testing
    case success(String)
    case failure(String)
}

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var flow: RootFlowModel
    @ObservedObject private var session: SessionStore
    let isInitialSetup: Bool

    @State private var scheme: ServerScheme
    @State private var host: String
    @State private var port: String
    @State private var testedConfiguration: ServerConfiguration?
    @State private var testState: ConnectionTestState = .idle

    init(flow: RootFlowModel, isInitialSetup: Bool) {
        self.flow = flow
        self.isInitialSetup = isInitialSetup
        _session = ObservedObject(wrappedValue: flow.session)
        let configuration = flow.configurationStore.configuration
        _scheme = State(initialValue: configuration?.scheme ?? .https)
        _host = State(initialValue: configuration?.host ?? "")
        _port = State(initialValue: configuration.map { String($0.port) } ?? "443")
    }

    var body: some View {
        NavigationStack {
            Form {
                if let error = flow.connectionError, isInitialSetup {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Picker("协议", selection: $scheme) {
                        ForEach(ServerScheme.allCases, id: \.self) { value in
                            Text(value.rawValue.uppercased()).tag(value)
                        }
                    }
                    .pickerStyle(.segmented)

                    TextField("IP 地址或域名", text: $host)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)

                    TextField("端口", text: $port)
                        .keyboardType(.numberPad)
                } header: {
                    Text("服务器")
                }

                Section("连接检查") {
                    connectionStatus

                    Button {
                        Task { await testConnection() }
                    } label: {
                        Label("测试连接", systemImage: "network")
                    }
                    .disabled(candidateConfiguration == nil || testState == .testing)

                    Button {
                        Task { await saveAndConnect() }
                    } label: {
                        Label("保存并连接", systemImage: "checkmark.circle")
                    }
                    .disabled(testedConfiguration != candidateConfiguration || testState == .testing)
                }

                accountSection
            }
            .onChange(of: scheme) { testedConfiguration = nil; testState = .idle }
            .onChange(of: host) { testedConfiguration = nil; testState = .idle }
            .onChange(of: port) { testedConfiguration = nil; testState = .idle }
        }
    }

    @ViewBuilder
    private var connectionStatus: some View {
        switch testState {
        case .idle:
            Label("请先测试连接", systemImage: "circle.dashed")
                .foregroundStyle(.secondary)
        case .testing:
            HStack {
                ProgressView()
                Text("正在测试…")
            }
        case let .success(message):
            Label(message, systemImage: "checkmark.circle.fill")
                .foregroundStyle(.green)
        case let .failure(message):
            Label(message, systemImage: "xmark.circle.fill")
                .foregroundStyle(.red)
        }
    }

    @ViewBuilder
    private var accountSection: some View {
        Section("账号") {
            if let user = session.user {
                LabeledContent("用户名", value: user.username)
                LabeledContent("角色", value: roleLabel(user.role))
                Button("修改密码") {
                    session.isPresentingPasswordChange = true
                }
                Button("退出登录", role: .destructive) {
                    Task { await session.logout() }
                }
            }
        }
    }

    private var candidateConfiguration: ServerConfiguration? {
        guard let portValue = Int(port) else { return nil }
        return try? ServerConfiguration(
            scheme: scheme,
            host: ServerAddressInput.normalizedHost(host),
            port: portValue
        )
    }

    private func testConnection() async {
        guard let configuration = candidateConfiguration else {
            testState = .failure("服务器地址或端口无效")
            return
        }

        testState = .testing
        let startedAt = Date()
        do {
            let health = try await flow.test(configuration)
            testedConfiguration = configuration
            let elapsedMS = max(1, Int(Date().timeIntervalSince(startedAt) * 1_000))
            testState = .success("\(health.service) v\(health.version) · \(elapsedMS) ms")
        } catch {
            testedConfiguration = nil
            testState = .failure(error.localizedDescription)
        }
    }

    private func saveAndConnect() async {
        guard let configuration = candidateConfiguration,
              testedConfiguration == configuration else { return }
        testState = .testing
        do {
            try await flow.saveAndConnect(configuration)
            if isInitialSetup {
                dismiss()
            }
        } catch {
            testState = .failure(error.localizedDescription)
        }
    }

    private func roleLabel(_ role: UserRole) -> String {
        switch role {
        case .normal: return "普通用户"
        case .advanced: return "高级用户"
        case .admin: return "管理员"
        }
    }
}
