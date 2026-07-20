import SwiftUI

struct PasswordChangeDraft: Equatable {
    var oldPassword = ""
    var newPassword = ""
    var confirmation = ""

    var validationMessage: String? {
        if oldPassword.isEmpty { return "请输入当前密码" }
        if !(6...20).contains(newPassword.count) { return "新密码须为 6–20 位" }
        if newPassword.allSatisfy({ $0.isNumber }) { return "新密码不能全部为数字" }
        if newPassword == oldPassword { return "新密码不能与当前密码相同" }
        if confirmation != newPassword { return "两次输入的新密码不一致" }
        return nil
    }
}

struct ChangePasswordView: View {
    @ObservedObject var session: SessionStore
    @State private var draft = PasswordChangeDraft()
    @State private var isSubmitting = false
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("修改密码") {
                    SecureField("当前密码", text: $draft.oldPassword)
                    SecureField("新密码（6–20 位，不能全为数字）", text: $draft.newPassword)
                    SecureField("再次输入新密码", text: $draft.confirmation)
                }

                if let message = errorMessage ?? draft.validationMessage,
                   !draft.oldPassword.isEmpty || !draft.newPassword.isEmpty || !draft.confirmation.isEmpty {
                    Section {
                        Text(message)
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Button {
                        submit()
                    } label: {
                        HStack {
                            Spacer()
                            if isSubmitting {
                                ProgressView()
                            } else {
                                Text("确认修改")
                            }
                            Spacer()
                        }
                    }
                    .disabled(isSubmitting || draft.validationMessage != nil)
                }
            }
            .navigationTitle("修改密码")
        }
    }

    private func submit() {
        guard draft.validationMessage == nil else { return }
        isSubmitting = true
        errorMessage = nil
        Task {
            defer { isSubmitting = false }
            do {
                try await session.changePassword(old: draft.oldPassword, new: draft.newPassword)
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
