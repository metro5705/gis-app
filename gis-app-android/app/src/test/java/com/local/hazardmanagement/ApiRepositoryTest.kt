package com.local.hazardmanagement

import com.local.hazardmanagement.model.MediaPayload
import com.local.hazardmanagement.model.MediaStage
import com.local.hazardmanagement.model.PointInput
import com.local.hazardmanagement.model.ViewMode
import com.local.hazardmanagement.network.ApiRepository
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ApiRepositoryTest {
    @Test fun healthResponseUsesServerJsonFieldNames() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("""{"status":"ok","service":"gis-point-app","version":"1.0.0","api_version":1,"server_time":"2026-07-17T00:00:00.000Z"}""").setHeader("Content-Type", "application/json"))
            server.start()
            val response = ApiRepository(server.url("/").toString()).health()
            assertEquals("ok", response.status)
            assertEquals("gis-point-app", response.service)
            assertEquals(1, response.apiVersion)
        }
    }

    @Test fun publicConfigEndpointDoesNotRequireAuth() {
        // GET /api/mobile/config 是公开端点，客户端首次启动即可调用，无需携带 token。
        MockWebServer().use { server ->
            server.enqueue(
                MockResponse()
                    .setBody(
                        """{"service":"gis-point-app","version":"1.0.0","api_version":1,"server_time":"2026-07-17T00:00:00.000Z","settings":{"amap":{"key":"web-key","security_code":"security-code"}}}"""
                    )
                    .setHeader("Content-Type", "application/json")
            )
            server.start()

            val response = ApiRepository(server.url("/").toString()).config()

            val request = server.takeRequest()
            assertEquals("/api/mobile/config", request.path)
            assertEquals(null, request.getHeader("Authorization"))
            assertEquals("", response.settings.amap.androidKey)
        }
    }

    @Test fun authenticatedBootstrapExposesAndroidKeyWithBearerToken() {
        // GET /api/mobile/bootstrap 需要 Authorization 头，且返回的 settings.amap 中包含 android_key。
        MockWebServer().use { server ->
            server.enqueue(
                MockResponse()
                    .setBody(
                        """{"service":"gis-point-app","version":"1.0.0","api_version":1,"server_time":"2026-07-17T00:00:00.000Z","settings":{"amap":{"key":"web-key","security_code":"security-code","android_key":"android-key-from-server"}}}"""
                    )
                    .setHeader("Content-Type", "application/json")
            )
            server.start()

            val response = ApiRepository(server.url("/").toString()).bootstrap("token")

            val request = server.takeRequest()
            assertEquals("/api/mobile/bootstrap", request.path)
            assertEquals("Bearer token", request.getHeader("Authorization"))
            assertEquals("android-key-from-server", response.settings.amap.androidKey)
        }
    }

    @Test fun loginRequestUsesServerJsonFieldNames() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("""{"token":"token","user":{"id":"u1","username":"admin","role":"admin"}}""").setHeader("Content-Type", "application/json"))
            server.start()
            ApiRepository(server.url("/").toString()).login("admin", "secret", "device")
            val request = server.takeRequest()
            val body = request.body.readUtf8()
            assertTrue(body.contains("\"username\":\"admin\""))
            assertTrue(body.contains("\"password\":\"secret\""))
            assertEquals("device", request.getHeader("X-Client-Device-Id"))
        }
    }

    @Test fun pointsRequestUsesViewModeAndFilters() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("[]").setHeader("Content-Type", "application/json"))
            server.start()
            val repo = ApiRepository(server.url("/").toString())
            repo.points("token", ViewMode.Construction, setOf("green", "yellow"), setOf("urgent"))
            val request = server.takeRequest()
            assertEquals("GET", request.method)
            assertEquals("Bearer token", request.getHeader("Authorization"))
            assertTrue(request.path!!.startsWith("/api/points?"))
            assertTrue(request.path!!.contains("view_mode=construction"))
            assertTrue(request.path!!.contains("color=green"))
            assertTrue(request.path!!.contains("urgency=urgent"))
        }
    }

    @Test fun createPointSendsViewModeInJsonBody() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody(pointJson()).setHeader("Content-Type", "application/json"))
            server.start()
            val repo = ApiRepository(server.url("/").toString())
            repo.createPoint("token", PointInput("A", "blue", "minor", 111.0, 25.0, "", "", null, null, null, null, emptyMap()), ViewMode.Construction)
            val request = server.takeRequest()
            assertEquals("/api/points", request.path)
            val body = request.body.readUtf8()
            assertTrue(body.contains("\"view_mode\":\"construction\""))
            assertTrue(body.contains("\"name\":\"A\""))
        }
    }

    @Test fun uploadMediaUsesImageFileAndStageField() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("""{"id":"m1","filename":"a.jpg","stage":"before"}""").setHeader("Content-Type", "application/json"))
            server.start()
            val repo = ApiRepository(server.url("/").toString())
            repo.uploadMedia("token", "p1", MediaStage.Before, MediaPayload(ByteArray(3) { 1 }, "a.jpg", "image/jpeg"), ViewMode.Construction)
            val request = server.takeRequest()
            assertEquals("/api/points/p1/images?view_mode=construction", request.path)
            val body = request.body.readUtf8()
            assertTrue(body.contains("name=\"stage\""))
            assertTrue(body.contains("before"))
            assertTrue(body.contains("name=\"image\"; filename=\"a.jpg\""))
        }
    }

    private fun pointJson() = """
        {"id":"p1","name":"A","color":"blue","urgency":"minor","lng":111.0,"lat":25.0,"reporter":"","remark":"","acceptance_status":"pending_acceptance","visible_in_acceptance":false,"visible_in_construction":true,"region":"","acceptance_workload":{},"image_count":0,"images":[],"before_images":[],"after_images":[],"acceptance_images":[]}
    """.trimIndent()
}
