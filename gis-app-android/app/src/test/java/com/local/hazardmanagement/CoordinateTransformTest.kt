package com.local.hazardmanagement

import com.local.hazardmanagement.geo.CoordinateTransform
import org.junit.Assert.assertEquals
import org.junit.Test

class CoordinateTransformTest {
    @Test fun leavesOutOfChinaCoordinateUnchanged() {
        val converted = CoordinateTransform.wgs84ToGcj02(-73.9857, 40.7484)
        assertEquals(-73.9857, converted.lng, 0.000001)
        assertEquals(40.7484, converted.lat, 0.000001)
    }

    @Test fun convertsYongzhouCoordinateToGcj02() {
        val converted = CoordinateTransform.wgs84ToGcj02(111.9409, 25.5859)
        assertEquals(111.94525, converted.lng, 0.001)
        assertEquals(25.58283, converted.lat, 0.001)
    }

    @Test fun approximatesGcj02BackToWgs84() {
        val original = CoordinateTransform.gcj02ToWgs84(111.94525, 25.58283)
        assertEquals(111.9409, original.lng, 0.003)
        assertEquals(25.5859, original.lat, 0.003)
    }
}
