package com.local.hazardmanagement

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class NetworkSecurityConfigTest {
    @Test
    fun manifestAllowsUserConfiguredHttpServer() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("android:usesCleartextTraffic=\"true\""))
        assertTrue(manifest.contains("android:networkSecurityConfig=\"@xml/network_security_config\""))
    }

    @Test
    fun networkSecurityConfigPermitsCleartextForConfiguredHosts() {
        val config = File("src/main/res/xml/network_security_config.xml")
        assertTrue(config.exists())
        assertEquals(
            "true",
            Regex("<base-config\\s+cleartextTrafficPermitted=\"([^\"]+)\"")
                .find(config.readText())
                ?.groupValues
                ?.get(1)
        )
    }
}
