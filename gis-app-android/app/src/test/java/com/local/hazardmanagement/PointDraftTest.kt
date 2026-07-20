package com.local.hazardmanagement

import com.local.hazardmanagement.points.PointDraft
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PointDraftTest {
    @Test fun requiresNameAndValidCoordinates() {
        assertFalse(PointDraft(name = "", lng = 111.0, lat = 25.0).isValid())
        assertFalse(PointDraft(name = "A", lng = 200.0, lat = 25.0).isValid())
        assertFalse(PointDraft(name = "A", lng = 111.0, lat = 91.0).isValid())
        assertTrue(PointDraft(name = "A", lng = 111.0, lat = 25.0).isValid())
    }

    @Test fun acceptanceWorkloadAllowsThreeDecimalPlaces() {
        assertTrue(PointDraft(name = "A", lng = 111.0, lat = 25.0, acceptanceWorkload = mapOf("x" to 1.234)).isValid())
        assertFalse(PointDraft(name = "A", lng = 111.0, lat = 25.0, acceptanceWorkload = mapOf("x" to 1.2345)).isValid())
        assertFalse(PointDraft(name = "A", lng = 111.0, lat = 25.0, acceptanceWorkload = mapOf("x" to 10000.0)).isValid())
    }
}
