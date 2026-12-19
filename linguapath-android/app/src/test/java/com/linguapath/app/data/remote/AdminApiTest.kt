package com.linguapath.app.data.remote

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class AdminApiTest {

    private lateinit var server: MockWebServer
    private lateinit var admin: AdminApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        admin = AdminApi(LeaderboardApi(server.url("/").toString().trimEnd('/'), "anon-key"))
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun listPlayersSendsTheAdminSessionNotTheAnonKey() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"total":2,"players":[{"id":"8f1c","nickname":"user_abc","xp":10,"lessons_done":1,"energy":30,"vip":true,"vip_until":"2027-01-18T00:00:00+00:00","reports":1,"created_at":"2026-12-19T08:00:00+00:00"}]}""",
            ),
        )

        val page = (admin.listPlayers("admin-session", "", 0) as ApiResult.Ok).value

        assertEquals(2, page.total)
        val player = page.players.single()
        assertEquals("user_abc", player.nickname)
        assertEquals(true, player.vip)
        assertEquals(1, player.reports)
        val request = server.takeRequest()
        assertEquals("/rest/v1/rpc/admin_list_players", request.path)
        assertEquals("Bearer admin-session", request.getHeader("Authorization"))
        assertEquals("anon-key", request.getHeader("apikey"))
    }

    @Test
    fun aPlayerWithoutAdminRightsIsRefused() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":false,"error":"forbidden"}"""))

        assertEquals(ApiResult.Failed("forbidden"), admin.listPlayers("player-session", "", 0))
    }

    @Test
    fun grantVipSendsTheDaysAndReturnsTheNewEndDate() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":true,"vip_until":"2027-01-18T00:00:00+00:00"}"""))

        assertEquals(
            ApiResult.Ok("2027-01-18T00:00:00+00:00"),
            admin.grantVip("admin-session", "8f1c-0000", 30),
        )
        val request = server.takeRequest()
        assertEquals("/rest/v1/rpc/admin_grant_vip", request.path)
        val body = request.body.readUtf8()
        assertTrue(body.contains("\"p_days\":30"))
        assertTrue(body.contains("\"p_player_id\":\"8f1c-0000\""))
    }

    @Test
    fun anExpiredSessionShowsAsHttp401() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(401))

        assertEquals(ApiResult.Failed("http_401"), admin.listReports("old-session"))
    }

    @Test
    fun reportsAreParsedWithBothNicknames() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"reports":[{"id":7,"created_at":"2026-12-19T09:00:00+00:00","reason":"spam","reported_player_id":"p2","reported_nickname":"Spammer","reporter_nickname":"Ali"}]}""",
            ),
        )

        val report = (admin.listReports("admin-session") as ApiResult.Ok).value.single()

        assertEquals(7L, report.id)
        assertEquals("spam", report.reason)
        assertEquals("Spammer", report.reportedNickname)
        assertEquals("Ali", report.reporterNickname)
    }
}
