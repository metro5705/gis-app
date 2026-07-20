package com.local.hazardmanagement

import com.local.hazardmanagement.core.ServerConfiguration
import com.local.hazardmanagement.core.ServerScheme
import com.local.hazardmanagement.core.normalizedServerHost
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerConfigurationTest {
    @Test fun normalizesHostFromFullUrl() {
        assertEquals("192.168.1.20", normalizedServerHost("http://192.168.1.20:3000/"))
    }

    @Test fun rejectsLocalhostAndInvalidPort() {
        assertNull(ServerConfiguration.create(ServerScheme.Http, "localhost", 3000))
        assertNull(ServerConfiguration.create(ServerScheme.Http, "192.168.1.20", 0))
    }

    @Test fun buildsBaseUrl() {
        val config = ServerConfiguration.create(ServerScheme.Https, "example.com", 8443)!!
        assertEquals("https://example.com:8443/", config.baseUrl)
    }

    @Test fun defaultServerMatchesTheBundledDeployment() {
        assertEquals("https://dt.636096.xyz:443/", ServerConfiguration.Default.baseUrl)
    }

    @Test fun migratesOnlyThePreviousBundledDefault() {
        val previous = ServerConfiguration(ServerScheme.Http, "dt.636096.xyz", 3000)
        val custom = ServerConfiguration(ServerScheme.Http, "example.com", 3000)

        assertEquals(ServerConfiguration.Default, ServerConfiguration.migrateBundledDefault(previous))
        assertEquals(custom, ServerConfiguration.migrateBundledDefault(custom))
    }
}
