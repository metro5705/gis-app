package com.local.hazardmanagement.map

import com.local.hazardmanagement.model.MapDisplay

object MapDisplayPolicy {
    fun isViewportCullingEnabled(pointCount: Int, display: MapDisplay): Boolean =
        pointCount > display.viewportCullingThreshold

    fun areLabelsVisible(zoom: Double, display: MapDisplay): Boolean =
        display.alwaysShowLabels ||
            zoom >= display.labelHideZoomThreshold
}
