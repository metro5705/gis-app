package com.local.hazardmanagement.ui

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import com.local.hazardmanagement.model.MediaPayload
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

fun Context.mediaPayload(uri: Uri): MediaPayload? {
    val mime = contentResolver.getType(uri) ?: "application/octet-stream"
    val name = displayName(uri) ?: defaultFilename(mime)
    val data = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
    return MediaPayload(data, name, mime)
}

fun Context.createCameraImageUri(): Uri {
    val dir = File(cacheDir, "camera").apply { mkdirs() }
    val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
    val file = File(dir, "IMG_$stamp.jpg")
    return FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
}

private fun Context.displayName(uri: Uri): String? {
    val cursor: Cursor? = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
    cursor?.use {
        if (it.moveToFirst()) return it.getString(0)
    }
    return null
}

private fun defaultFilename(mime: String): String {
    val ext = when {
        mime.contains("png") -> "png"
        mime.contains("webp") -> "webp"
        mime.startsWith("video/") -> "mp4"
        else -> "jpg"
    }
    return "media_${System.currentTimeMillis()}.$ext"
}
