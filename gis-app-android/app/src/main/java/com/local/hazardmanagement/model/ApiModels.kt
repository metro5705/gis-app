package com.local.hazardmanagement.model

import com.google.gson.annotations.SerializedName
import java.util.UUID

enum class ViewMode(val raw: String) { @SerializedName("construction") Construction("construction"), @SerializedName("acceptance") Acceptance("acceptance") }
enum class MediaStage(val raw: String) { @SerializedName("before") Before("before"), @SerializedName("after") After("after"), @SerializedName("acceptance") Acceptance("acceptance") }
enum class UserRole { @SerializedName("normal") Normal, @SerializedName("advanced") Advanced, @SerializedName("admin") Admin }

data class HealthResponse(
    val status: String = "",
    val service: String = "",
    val version: String = "",
    @SerializedName("api_version") val apiVersion: Int = 0,
    @SerializedName("server_time") val serverTime: String = ""
)

data class AndroidUpdateInfo(
    @SerializedName("version_name") val versionName: String = "",
    @SerializedName("version_code") val versionCode: Int = 0,
    @SerializedName("apk_url") val apkUrl: String = "",
    val sha256: String = "",
    @SerializedName("size_bytes") val sizeBytes: Long = 0,
    @SerializedName("release_notes") val releaseNotes: String = "",
    @SerializedName("published_at") val publishedAt: String = ""
)

data class BootstrapCapabilities(
    @SerializedName("view_modes") val viewModes: List<ViewMode> = emptyList(),
    @SerializedName("anonymous_browsing") val anonymousBrowsing: Boolean = false,
    @SerializedName("media_upload") val mediaUpload: Boolean = false,
    @SerializedName("watermark_parse") val watermarkParse: Boolean = false,
    @SerializedName("android_updates") val androidUpdates: Boolean = false
)

data class BootstrapLimits(
    @SerializedName("image_mb") val imageMB: Int = 20,
    @SerializedName("video_mb") val videoMB: Int = 50,
    @SerializedName("media_stage_counts") val mediaStageCounts: Map<String, Int> = mapOf("before" to 3, "after" to 3, "acceptance" to 9)
) {
    fun limit(stage: MediaStage): Int = mediaStageCounts[stage.raw] ?: 0
}

data class BootstrapStatuses(
    @SerializedName("construction_order") val constructionOrder: List<String> = listOf("green", "yellow", "blue", "temporary", "red"),
    @SerializedName("construction_labels") val constructionLabels: Map<String, String> = mapOf("green" to "已完工", "yellow" to "待割接", "blue" to "待施工", "temporary" to "临时处理", "red" to "无法完工"),
    @SerializedName("urgency_labels") val urgencyLabels: Map<String, String> = mapOf("urgent" to "建设派单", "important" to "维护派单", "minor" to "待派单"),
    @SerializedName("acceptance_order") val acceptanceOrder: List<String> = listOf("pending_acceptance", "rectification_required", "accepted"),
    @SerializedName("acceptance_labels") val acceptanceLabels: Map<String, String> = mapOf("pending_acceptance" to "待验收", "rectification_required" to "验收需整改", "accepted" to "验收通过")
) {
    companion object {
        val fallback = BootstrapStatuses(
            constructionOrder = listOf("green", "yellow", "blue", "temporary", "red"),
            constructionLabels = mapOf("green" to "已完工", "yellow" to "待割接", "blue" to "待施工", "temporary" to "临时处理", "red" to "无法完工"),
            urgencyLabels = mapOf("urgent" to "建设派单", "important" to "维护派单", "minor" to "待派单"),
            acceptanceOrder = listOf("pending_acceptance", "rectification_required", "accepted"),
            acceptanceLabels = mapOf("pending_acceptance" to "待验收", "rectification_required" to "验收需整改", "accepted" to "验收通过")
        )
    }
}

data class MarkerColor(val outer: String = "#6B7280", val inner: String = "#D1D5DB")
data class MarkerCondition(val field: String = "", val value: String = "")
data class MarkerRule(
    @SerializedName("markerKey") val markerKey: String = "",
    val label: String = "",
    val enabled: Boolean = false,
    val logic: String = "and",
    val conditions: List<MarkerCondition> = emptyList()
)
data class MapDisplay(
    @SerializedName("zoom_indicator_visible") val zoomIndicatorVisible: Boolean = true,
    @SerializedName("label_hide_zoom_threshold") val labelHideZoomThreshold: Int = 11,
    @SerializedName("viewport_culling_threshold") val viewportCullingThreshold: Int = 150,
    @SerializedName("always_show_labels") val alwaysShowLabels: Boolean = false
)
data class AmapSettings(
    val key: String = "",
    @SerializedName("security_code") val securityCode: String = "",
    @SerializedName("android_key") val androidKey: String = ""
)
data class BootstrapSettings(
    val amap: AmapSettings = AmapSettings(),
    @SerializedName("marker_colors") val markerColors: Map<String, MarkerColor> = emptyMap(),
    @SerializedName("marker_rules") val markerRules: List<MarkerRule> = emptyList(),
    @SerializedName("map_display") val mapDisplay: MapDisplay = MapDisplay()
)
data class BootstrapResponse(
    val service: String = "",
    val version: String = "",
    @SerializedName("api_version") val apiVersion: Int = 0,
    @SerializedName("server_time") val serverTime: String = "",
    val capabilities: BootstrapCapabilities = BootstrapCapabilities(),
    val limits: BootstrapLimits = BootstrapLimits(),
    val statuses: BootstrapStatuses = BootstrapStatuses.fallback,
    val settings: BootstrapSettings = BootstrapSettings()
)

data class UserDTO(
    val id: String = "",
    val username: String = "",
    val role: UserRole = UserRole.Normal,
    val regions: List<String> = emptyList(),
    @SerializedName("default_region") val defaultRegion: String = "",
    @SerializedName("must_change_password") val mustChangePassword: Boolean = false,
    @SerializedName("last_login_at") val lastLoginAt: String? = null
)
data class LoginResponse(val token: String = "", val user: UserDTO = UserDTO())
data class CurrentUserResponse(val user: UserDTO = UserDTO())

data class PointMedia(val id: String = "", val filename: String = "", val stage: MediaStage = MediaStage.Before) {
    val isVideo: Boolean get() = filename.substringAfterLast('.', "").lowercase() in setOf("mp4", "webm", "mov", "avi", "mkv")
}

data class PointDTO(
    val id: String = "",
    val name: String = "",
    val color: String = "blue",
    val urgency: String = "minor",
    val lng: Double = 0.0,
    val lat: Double = 0.0,
    val reporter: String = "",
    val remark: String = "",
    @SerializedName("acceptance_status") val acceptanceStatus: String = "pending_acceptance",
    @SerializedName("visible_in_acceptance") val visibleInAcceptance: Boolean = false,
    @SerializedName("visible_in_construction") val visibleInConstruction: Boolean = true,
    val region: String = "",
    @SerializedName("acceptance_workload") val acceptanceWorkload: Map<String, Double> = emptyMap(),
    @SerializedName("creator_id") val creatorID: String? = null,
    @SerializedName("creator_name") val creatorName: String? = null,
    @SerializedName("created_at") val createdAt: String? = null,
    @SerializedName("completed_at") val completedAt: String? = null,
    @SerializedName("image_count") val imageCount: Int = 0,
    val images: List<PointMedia> = emptyList(),
    @SerializedName("before_images") val beforeImages: List<PointMedia> = emptyList(),
    @SerializedName("after_images") val afterImages: List<PointMedia> = emptyList(),
    @SerializedName("acceptance_images") val acceptanceImages: List<PointMedia> = emptyList()
) {
    fun statusLabel(mode: ViewMode, statuses: BootstrapStatuses): String = if (mode == ViewMode.Acceptance) {
        statuses.acceptanceLabels[acceptanceStatus] ?: acceptanceStatus
    } else {
        statuses.constructionLabels[color] ?: color
    }

    fun searchableText(mode: ViewMode, statuses: BootstrapStatuses): String = listOf(
        name, reporter, remark, statusLabel(mode, statuses), statuses.urgencyLabels[urgency] ?: urgency
    ).joinToString(" ")
}

data class PointInput(
    val name: String,
    val color: String,
    val urgency: String,
    val lng: Double,
    val lat: Double,
    val reporter: String,
    val remark: String,
    @SerializedName("acceptance_status") val acceptanceStatus: String?,
    @SerializedName("visible_in_acceptance") val visibleInAcceptance: Boolean?,
    @SerializedName("visible_in_construction") val visibleInConstruction: Boolean?,
    val region: String?,
    @SerializedName("acceptance_workload") val acceptanceWorkload: Map<String, Double>
)

data class PointMutationRequest(
    val name: String,
    val color: String,
    val urgency: String,
    val lng: Double,
    val lat: Double,
    val reporter: String,
    val remark: String,
    @SerializedName("acceptance_status") val acceptanceStatus: String?,
    @SerializedName("visible_in_acceptance") val visibleInAcceptance: Boolean?,
    @SerializedName("visible_in_construction") val visibleInConstruction: Boolean?,
    val region: String?,
    @SerializedName("acceptance_workload") val acceptanceWorkload: Map<String, Double>,
    @SerializedName("view_mode") val viewMode: String
) {
    constructor(input: PointInput, mode: ViewMode) : this(
        input.name, input.color, input.urgency, input.lng, input.lat, input.reporter, input.remark,
        input.acceptanceStatus, input.visibleInAcceptance, input.visibleInConstruction, input.region,
        input.acceptanceWorkload, mode.raw
    )
}

data class WatermarkResult(val success: Boolean = false, val lng: Double = 0.0, val lat: Double = 0.0, val name: String = "")
data class MediaPayload(val data: ByteArray, val filename: String, val mimeType: String) {
    val id: String = UUID.randomUUID().toString()
    override fun equals(other: Any?) = other is MediaPayload && id == other.id
    override fun hashCode() = id.hashCode()
}
