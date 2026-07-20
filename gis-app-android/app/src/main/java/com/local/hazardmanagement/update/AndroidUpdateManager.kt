package com.local.hazardmanagement.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.local.hazardmanagement.model.AndroidUpdateInfo
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

enum class InstallLaunchResult { InstallerStarted, PermissionRequired }

class AndroidUpdateManager(context: Context) {
    private val appContext = context.applicationContext
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.MINUTES)
        .build()

    fun download(
        update: AndroidUpdateInfo,
        baseUrl: String,
        onProgress: (Int) -> Unit
    ): File {
        if (update.sizeBytes < 1 || !update.sha256.matches(Regex("[a-fA-F0-9]{64}"))) {
            throw IOException("服务器返回的更新清单无效")
        }
        val url = UpdatePolicy.resolveApkUrl(baseUrl, update.apkUrl)
        val request = Request.Builder().url(url).get().build()
        val directory = appContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: throw IOException("无法创建更新下载目录")
        if (!directory.exists() && !directory.mkdirs()) {
            throw IOException("无法创建更新下载目录")
        }

        val filename = Uri.parse(update.apkUrl).lastPathSegment
            ?.takeIf { it.matches(Regex("[A-Za-z0-9._-]+\\.apk", RegexOption.IGNORE_CASE)) }
            ?: "gis-app-android-${update.versionName}.apk"
        val target = File(directory, filename)
        val partial = File(directory, "$filename.part")
        partial.delete()

        try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) throw IOException("下载更新失败（HTTP ${response.code}）")
                val body = response.body ?: throw IOException("服务器未返回更新文件")
                val responseSize = body.contentLength()
                if (responseSize > 0 && responseSize != update.sizeBytes) {
                    throw IOException("更新文件大小与服务器清单不一致")
                }

                body.byteStream().use { input ->
                    FileOutputStream(partial).use { output ->
                        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                        var total = 0L
                        var lastProgress = -1
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                            total += count
                            val progress = ((total * 100) / update.sizeBytes).coerceIn(0, 100).toInt()
                            if (progress != lastProgress) {
                                lastProgress = progress
                                onProgress(progress)
                            }
                        }
                    }
                }
            }

            if (partial.length() != update.sizeBytes) {
                throw IOException("更新文件下载不完整")
            }
            if (!sha256(partial).equals(update.sha256, ignoreCase = true)) {
                throw IOException("更新文件校验失败")
            }
            if (target.exists() && !target.delete()) throw IOException("无法替换旧更新文件")
            if (!partial.renameTo(target)) throw IOException("无法保存更新文件")
            onProgress(100)
            return target
        } catch (error: Throwable) {
            partial.delete()
            throw error
        }
    }

    fun launchInstaller(apk: File): InstallLaunchResult {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !appContext.packageManager.canRequestPackageInstalls()
        ) {
            val permissionIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${appContext.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            appContext.startActivity(permissionIntent)
            return InstallLaunchResult.PermissionRequired
        }

        val uri = FileProvider.getUriForFile(
            appContext,
            "${appContext.packageName}.fileprovider",
            apk
        )
        val installIntent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        appContext.startActivity(installIntent)
        return InstallLaunchResult.InstallerStarted
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { byte -> "%02x".format(byte.toInt() and 0xff) }
    }
}
