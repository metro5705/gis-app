package com.local.hazardmanagement

import com.local.hazardmanagement.map.MarkerStyleResolver
import com.local.hazardmanagement.model.MarkerCondition
import com.local.hazardmanagement.model.MarkerRule
import com.local.hazardmanagement.model.MarkerColor
import com.local.hazardmanagement.model.PointDTO
import com.local.hazardmanagement.model.ViewMode
import org.junit.Assert.assertEquals
import org.junit.Test

class MarkerStyleTest {
    @Test fun constructionUrgencyControlsYellowBlueMarkers() {
        val point = point(color = "yellow", urgency = "urgent")
        assertEquals("magenta", MarkerStyleResolver.markerKey(point, ViewMode.Construction, emptyList()))
    }

    @Test fun enabledRulesOverrideDefaultMarkers() {
        val rule = MarkerRule("purple", "custom", true, "and", listOf(MarkerCondition("color", "green")))
        assertEquals("purple", MarkerStyleResolver.markerKey(point(color = "green"), ViewMode.Construction, listOf(rule)))
    }

    @Test fun acceptanceStatusesUseTheSameMarkerKeysAsWeb() {
        assertEquals("yellow", MarkerStyleResolver.markerKey(point("blue").copy(acceptanceStatus = "pending_acceptance"), ViewMode.Acceptance, emptyList()))
        assertEquals("orange", MarkerStyleResolver.markerKey(point("blue").copy(acceptanceStatus = "rectification_required"), ViewMode.Acceptance, emptyList()))
        assertEquals("green", MarkerStyleResolver.markerKey(point("blue").copy(acceptanceStatus = "accepted"), ViewMode.Acceptance, emptyList()))
    }

    @Test fun markerColorsMatchWebDefaultsAndServerOverrides() {
        assertEquals("#F40BDC", MarkerStyleResolver.resolve("magenta", emptyMap()).outerHex)
        assertEquals(
            "#010203",
            MarkerStyleResolver.resolve("green", mapOf("green" to MarkerColor("#010203", "#040506"))).outerHex
        )
    }

    private fun point(color: String, urgency: String = "minor") = PointDTO(
        id = "p1", name = "点位", color = color, urgency = urgency, lng = 111.0, lat = 25.0,
        reporter = "", remark = "", acceptanceStatus = "pending_acceptance",
        visibleInAcceptance = false, visibleInConstruction = true, region = "", acceptanceWorkload = emptyMap(),
        creatorID = null, creatorName = null, createdAt = null, completedAt = null, imageCount = 0,
        images = emptyList(), beforeImages = emptyList(), afterImages = emptyList(), acceptanceImages = emptyList()
    )
}
