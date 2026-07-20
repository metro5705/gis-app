package com.local.hazardmanagement

import com.local.hazardmanagement.model.AndroidUpdateInfo
import com.local.hazardmanagement.update.UpdatePolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test

class UpdatePolicyTest {
    @Test fun onlyHigherVersionCodesAreUpdates() {
        assertFalse(UpdatePolicy.isUpdateAvailable(1, update(1)))
        assertFalse(UpdatePolicy.isUpdateAvailable(2, update(1)))
        assertTrue(UpdatePolicy.isUpdateAvailable(1, update(2)))
    }

    @Test fun resolvesServerRelativeApkUrls() {
        assertEquals(
            "http://192.168.1.7:3000/downloads/android/client.apk",
            UpdatePolicy.resolveApkUrl(
                "http://192.168.1.7:3000/",
                "/downloads/android/client.apk"
            )
        )
    }

    @Test fun rejectsApksHostedByAnotherServer() {
        assertThrows(IllegalArgumentException::class.java) {
            UpdatePolicy.resolveApkUrl(
                "https://gis.example.com/",
                "https://downloads.example.com/client.apk"
            )
        }
    }

    private fun update(versionCode: Int) = AndroidUpdateInfo(versionCode = versionCode)
}
