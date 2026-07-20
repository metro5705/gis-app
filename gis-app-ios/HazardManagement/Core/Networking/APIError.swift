import Foundation

enum APIError: Error, Equatable, LocalizedError {
    case notConfigured
    case invalidResponse
    case unauthorized
    case forbidden(String)
    case validation(String)
    case server(String)
    case transport(String)
    case decoding(String)

    var errorDescription: String? {
        switch self {
        case .notConfigured: return "请先配置服务器地址"
        case .invalidResponse: return "服务器响应无效"
        case .unauthorized: return "登录已失效，请重新登录"
        case let .forbidden(message): return message.isEmpty ? "权限不足" : message
        case let .validation(message): return message.isEmpty ? "提交内容有误" : message
        case let .server(message): return message
        case let .transport(message): return message.isEmpty ? "无法连接服务器" : message
        case let .decoding(message): return message
        }
    }
}
