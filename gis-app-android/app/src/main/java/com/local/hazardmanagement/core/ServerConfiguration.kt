package com.local.hazardmanagement.core

import java.net.URI

enum class ServerScheme(val raw: String) { Http("http"), Https("https") }

data class ServerConfiguration(val scheme: ServerScheme, val host: String, val port: Int) {
    val baseUrl: String get() {
        // IPv6 字面量需用方括号包裹，否则 Retrofit/HttpUrl 解析会抛异常。
        val hostPart = if (host.contains(':') && !host.startsWith("[")) "[$host]" else host
        return "${scheme.raw}://$hostPart:$port/"
    }

    companion object {
        val Default = ServerConfiguration(ServerScheme.Https, "dt.636096.xyz", 443)
        private val PreviousBundledDefault = ServerConfiguration(ServerScheme.Http, "dt.636096.xyz", 3000)

        fun migrateBundledDefault(configuration: ServerConfiguration): ServerConfiguration =
            if (configuration == PreviousBundledDefault) Default else configuration

        fun create(scheme: ServerScheme, host: String, port: Int): ServerConfiguration? {
            val normalized = normalizedServerHost(host)
            if (normalized.isBlank() || normalized.equals("localhost", ignoreCase = true)) return null
            if (normalized == "127.0.0.1" || normalized == "::1") return null
            if (port !in 1..65535) return null
            if (!isIp(normalized) && !isDnsHost(normalized)) return null
            return ServerConfiguration(scheme, normalized, port)
        }
    }
}

fun normalizedServerHost(input: String): String {
    val value = input.trim()
    if (value.contains("://")) {
        runCatching { URI(value).host }.getOrNull()?.takeIf { it.isNotBlank() }?.let { return it }
    }
    return value.trim('/')
}

private fun isIp(host: String): Boolean {
    val ipv4 = Regex("""^(25[0-5]|2[0-4]\d|[01]?\d?\d)(\.(25[0-5]|2[0-4]\d|[01]?\d?\d)){3}$""")
    return ipv4.matches(host) || isIpv6(host)
}

private fun isIpv6(host: String): Boolean {
    if (!host.contains(':')) return false
    if (host.contains(":::")) return false          // 拒绝 ":::" / "::::" 这类
    if (host.split("::").size > 2) return false      // 至多一处 "::" 压缩
    return host.split(":").all { group ->
        group.isEmpty() || (group.length <= 4 && group.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' })
    }
}

private fun isDnsHost(host: String): Boolean {
    if (host.length > 253) return false
    return host.split('.').all { label ->
        label.length in 1..63 && label.first() != '-' && label.last() != '-' && label.all { it.isLetterOrDigit() || it == '-' }
    }
}
