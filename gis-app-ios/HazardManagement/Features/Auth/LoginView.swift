import SwiftUI

struct LoginDraft: Equatable {
    var username = ""
    var password = ""
    var hasAcceptedPrivacyPolicy = false

    var canSubmit: Bool {
        !username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
            !password.isEmpty &&
            hasAcceptedPrivacyPolicy
    }
}

private enum LoginField: Hashable {
    case username
    case password
}

struct LoginView: View {
    @ObservedObject var flow: RootFlowModel
    @ObservedObject private var session: SessionStore

    @State private var draft = LoginDraft()
    @State private var isSubmitting = false
    @State private var errorMessage: String?
    @State private var isShowingPrivacyPolicy = false
    @State private var isShowingServerSettings = false
    @FocusState private var focusedField: LoginField?

    init(flow: RootFlowModel) {
        self.flow = flow
        _session = ObservedObject(wrappedValue: flow.session)
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .topTrailing) {
                ScrollView {
                    responsiveContent(for: proxy.size)
                        .frame(maxWidth: .infinity, minHeight: proxy.size.height)
                        .padding(.horizontal, 24)
                        .padding(.vertical, 24)
                }
                .scrollDismissesKeyboard(.interactively)

                Button {
                    isShowingServerSettings = true
                } label: {
                    Image(systemName: "gearshape.fill")
                        .font(.title3)
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.bordered)
                .clipShape(Circle())
                .padding(16)
                .accessibilityLabel("服务器设置")
            }
            .background(Color(uiColor: .systemGroupedBackground))
        }
        .task {
            guard focusedField == nil else { return }
            await Task.yield()
            focusedField = .username
        }
        .sheet(isPresented: $isShowingPrivacyPolicy) {
            PrivacyPolicyView()
        }
        .sheet(isPresented: $isShowingServerSettings) {
            SettingsView(flow: flow, isInitialSetup: true)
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
                    if draft.canSubmit && flow.isConnectionReady && !isSubmitting {
                        submit()
                    }
                }
                .loginFieldStyle()
                .accessibilityLabel("密码")

            connectionStatus

            if let message = errorMessage ?? flow.connectionError {
                Label(message, systemImage: "exclamationmark.circle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("登录失败：\(message)")
            }

            privacyConsent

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
            .disabled(!draft.canSubmit || !flow.isConnectionReady || isSubmitting)
            .accessibilityHint("登录隐患管理系统")
        }
        .frame(maxWidth: 420)
    }

    @ViewBuilder
    private var connectionStatus: some View {
        if flow.isConnecting {
            HStack(spacing: 8) {
                ProgressView()
                    .controlSize(.small)
                Text("正在连接服务器…")
                    .font(.footnote)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var privacyConsent: some View {
        HStack(spacing: 8) {
            Button {
                draft.hasAcceptedPrivacyPolicy.toggle()
            } label: {
                Image(systemName: draft.hasAcceptedPrivacyPolicy ? "checkmark.square.fill" : "square")
                    .font(.title3)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("同意隐私政策")
            .accessibilityValue(draft.hasAcceptedPrivacyPolicy ? "已勾选" : "未勾选")

            Button {
                isShowingPrivacyPolicy = true
            } label: {
                Text("我已阅读并同意《隐私政策》")
                    .font(.footnote)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .buttonStyle(.plain)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func submit() {
        guard draft.canSubmit, flow.isConnectionReady, !isSubmitting else { return }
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

private struct PrivacyPolicyView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("版本 1.0 · 更新日期：2026-07-16")
                        .foregroundStyle(.secondary)
                    Text("本应用用于隐患点位的地图查看、施工处理和验收管理。使用前请阅读以下内容：")
                    policyItem("1. 服务器与账号", "服务器地址保存在本机；登录信息会发送到您指定的 Web 服务器，登录令牌与随机设备标识保存在本机，用于身份验证和登录安全。")
                    policyItem("2. 定位与地图", "仅在地图定位、选择当前位置或导航时使用位置信息。地图展示由 Apple 地图服务提供，Apple 可能按其规则处理网络、设备和定位信息。")
                    policyItem("3. 相机、相册与文件", "仅在您拍摄、选择或上传施工及验收媒体时访问相机、照片、视频和所选文件，内容会上传到您配置的 Web 服务器。")
                    policyItem("4. 数据共享与保存", "业务数据由您指定的 Web 服务器保存；除提供地图能力、完成业务请求或法律要求外，本应用不会主动向无关第三方提供业务数据。")
                    policyItem("5. 您的选择", "您可在系统设置中撤回定位、相机、麦克风或照片权限；业务数据的查询、更正与删除请联系所连接 Web 系统的管理员。")
                }
                .padding(20)
            }
            .navigationTitle("隐私政策")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("关闭") { dismiss() }
                }
            }
        }
    }

    private func policyItem(_ title: String, _ content: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).fontWeight(.semibold)
            Text(content)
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
