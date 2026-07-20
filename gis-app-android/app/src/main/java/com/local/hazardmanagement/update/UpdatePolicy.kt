package com.local.hazardmanagement.update

import com.local.hazardmanagement.model.AndroidUpdateInfo
import java.net.URI

object UpdatePolicy {
    fun isUpdateAvailable(currentVersionCode: Int, update: AndroidUpdateInfo): Boolean =
        update.versionCode > currentVersionCode

    fun resolveApkUrl(baseUrl: String, apkUrl: String): String {
        val base = URI(baseUrl)
        val resolved = base.resolve(apkUrl)
        require(
            resolved.scheme.equals(base.scheme, ignoreCase = true) &&
                resolved.host.equals(base.host, ignoreCase = true) &&
                effectivePort(resolved) == effectivePort(base)
        ) { "更新包必须由当前服务器提供" }
        return resolved.toString()
    }

    private fun effectivePort(uri: URI): Int = when {
        uri.port >= 0 -> uri.port
        uri.scheme.equals("https", ignoreCase = true) -> 443
        else -> 80
    }
}
