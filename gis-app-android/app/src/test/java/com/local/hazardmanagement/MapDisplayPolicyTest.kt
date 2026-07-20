package com.local.hazardmanagement

import com.local.hazardmanagement.map.MapDisplayPolicy
import com.local.hazardmanagement.model.MapDisplay
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MapDisplayPolicyTest {
    private val webDefaults = MapDisplay(
        labelHideZoomThreshold = 11,
        viewportCullingThreshold = 150,
        alwaysShowLabels = false
    )

    @Test fun cullingStartsOnlyAboveTheWebThreshold() {
        assertFalse(MapDisplayPolicy.isViewportCullingEnabled(150, webDefaults))
        assertTrue(MapDisplayPolicy.isViewportCullingEnabled(151, webDefaults))
    }

    @Test fun labelsAlwaysFollowTheServerZoomThreshold() {
        assertFalse(MapDisplayPolicy.areLabelsVisible(10.9, webDefaults))
        assertTrue(MapDisplayPolicy.areLabelsVisible(11.0, webDefaults))
        assertTrue(MapDisplayPolicy.areLabelsVisible(3.0, webDefaults.copy(alwaysShowLabels = true)))
    }
}
