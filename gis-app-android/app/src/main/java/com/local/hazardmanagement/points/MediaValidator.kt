package com.local.hazardmanagement.points

import com.local.hazardmanagement.model.BootstrapLimits
import com.local.hazardmanagement.model.MediaPayload
import com.local.hazardmanagement.model.MediaStage

object MediaValidator {
    fun validate(payload: MediaPayload, stage: MediaStage, existingCount: Int, limits: BootstrapLimits): String? {
        if (existingCount >= limits.limit(stage)) return "已达到本阶段上限（${limits.limit(stage)} 个）"
        val maxMB = if (payload.mimeType.startsWith("video/")) limits.videoMB else limits.imageMB
        if (payload.data.size > maxMB * 1024 * 1024) return "文件大小超过 ${maxMB}MB"
        return null
    }
}
