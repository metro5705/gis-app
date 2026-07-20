package com.local.hazardmanagement.ui

import com.local.hazardmanagement.AppUiState
import com.local.hazardmanagement.core.ServerConfiguration
import com.local.hazardmanagement.core.ServerScheme
import com.local.hazardmanagement.model.PointDTO
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UiHelpersTest {
    @Test
    fun mediaUrlReturnsNullWithoutServerConfiguration() {
        assertNull(mediaUrl(AppUiState(configuration = null), "photo.jpg"))
    }

    @Test
    fun mediaUrlBuildsUploadUrlFromServerConfiguration() {
        val state = AppUiState(configuration = ServerConfiguration(ServerScheme.Http, "192.168.1.20", 3000))

        assertEquals("http://192.168.1.20:3000/uploads/photo.jpg", mediaUrl(state, "photo.jpg"))
    }

    @Test
    fun mediaUrlRejectsPathLikeFilenames() {
        val state = AppUiState(configuration = ServerConfiguration(ServerScheme.Http, "192.168.1.20", 3000))

        assertNull(mediaUrl(state, "../photo.jpg"))
        assertNull(mediaUrl(state, "nested\\photo.jpg"))
    }

    @Test
    fun amapNavigationUriUsesGcj02Coordinates() {
        val uri = amapNavigationUriString(
            PointDTO(id = "p1", name = "点位 A", lng = 111.9409, lat = 25.5859)
        )

        assertEquals(true, uri.startsWith("androidamap://navi?"))
        assertEquals(true, uri.contains("poiname=%E7%82%B9%E4%BD%8D%20A"))
        assertEquals(true, uri.contains("dev=0"))
    }
}
