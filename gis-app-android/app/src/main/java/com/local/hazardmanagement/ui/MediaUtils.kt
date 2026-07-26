package com.local.hazardmanagement.ui

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import com.local.hazardmanagement.model.MediaPayload
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

suspend fun Context.mediaPayload(uri: Uri): MediaPayload? = withContext(Dispatchers.IO) {
    val mime = contentResolver.getType(uri) ?: "application/octet-stream"
    val name = displayName(uri) ?: defaultFilename(mime)
    val data = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@withContext null
    MediaPayload(data, name, mime)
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
